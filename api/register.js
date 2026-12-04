const { google } = require('googleapis');
const Stripe = require('stripe');
const { gstPortionCents } = require('./gst');
const { findCoupon, applyDiscountCents } = require('./coupons');
const {
  WINTER_PEP_DROPIN_CAP,
  WINTER_PEP_SESSION_IDS,
  isWinterPepProgramLabel,
} = require('./winter-pep-config');

const SPREADSHEET_ID               = process.env.GOOGLE_SPREADSHEET_ID;
const REGISTRATIONS_SPREADSHEET_ID = process.env.GOOGLE_REGISTRATIONS_SPREADSHEET_ID;
const SHEET_REGISTRATIONS          = 'Registrations';
const SCHEDULE_SHEET               = 'Schedule';

const DEFAULT_DROPIN_COST = 55; // CAD, used when a Schedule row leaves Cost blank

function getSessionCost(obj) {
  const raw = parseFloat(obj['Cost']);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_DROPIN_COST;
}

// Winter 2027 Power Edge Pro sessions (Wednesday and Thursday cohorts, see
// winter-pep-config.js) run a hard capacity partition: only 4 of each session's 18 seats
// are ever sold as drop-in — the other 14 are reserved for the 10-session program and
// never spill over, even if the program under-sells. A program registration is told apart
// from a drop-in registration by the sessionLabel text already written to column C of the
// Registrations sheet. When full-program registration closes, bump WINTER_PEP_DROPIN_CAP
// up (e.g. to 18) to open the unsold program seats to drop-in. Every other session simply
// enforces "Max Participants" from the Schedule sheet.

function getAuth() {
  let raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (raw && raw.startsWith('"') && raw.endsWith('"')) raw = raw.slice(1, -1);
  raw = raw.replace(/\n/g, '\\n');
  const credentials = JSON.parse(raw);
  return new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const {
    sessionId, player_first, player_last, level, birth_year,
    association_team, competitive_level, parent_name, phone, email, mailList, couponCode,
  } = req.body || {};

  // Server-side validation
  const requiredFields = { sessionId, player_first, player_last, birth_year, association_team, competitive_level, parent_name, phone, email };
  if (Object.values(requiredFields).some(v => !v || !String(v).trim())) {
    return res.status(400).json({ error: 'Missing required fields.' });
  }
  if (!String(email).includes('@')) {
    return res.status(400).json({ error: 'Invalid email address.' });
  }

  try {
    const auth = await getAuth().getClient();
    const sheets = google.sheets({ version: 'v4', auth });

    // Fetch the unified schedule sheet and existing registrations in parallel.
    const [scheduleRes, regRes] = await Promise.all([
      sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range:         `${SCHEDULE_SHEET}!A1:I`,
      }),
      sheets.spreadsheets.values.get({
        spreadsheetId: REGISTRATIONS_SPREADSHEET_ID,
        range:         `${SHEET_REGISTRATIONS}!B1:C10000`,
      }),
    ]);

    const scheduleRows = scheduleRes.data.values || [];
    const regRows      = regRes.data.values || [];
    const headers      = scheduleRows[0] || [];

    // Validate the session ID exists in the schedule sheet.
    const sessionRow = scheduleRows.slice(1).find(row => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = row[i] || ''; });
      return obj['SessionID'] === String(sessionId).trim();
    });

    if (!sessionRow) {
      return res.status(400).json({ error: 'Invalid session.' });
    }

    const sessionObj = {};
    headers.forEach((h, i) => { sessionObj[h] = sessionRow[i] || ''; });

    const maxParticipants  = parseInt(sessionObj['Max Participants'], 10);
    const trimmedSessionId = String(sessionId).trim();

    const isWinterPepDropin = WINTER_PEP_SESSION_IDS.has(trimmedSessionId);

    // Count live registrations for this session to enforce capacity. Winter PEP sessions
    // run a hard partition, so only drop-in-labeled rows count against the drop-in cap —
    // program registrations are tracked separately and never eat into this pool.
    const regCount = regRows
      .slice(1)
      .filter(row => {
        if (row[0] !== trimmedSessionId) return false;
        return isWinterPepDropin ? !isWinterPepProgramLabel(row[1]) : true;
      }).length;

    const capacity = isWinterPepDropin ? WINTER_PEP_DROPIN_CAP : maxParticipants;
    if (regCount >= capacity) {
      return res.status(409).json({ error: 'Sorry, this session is now full.' });
    }

    // Human-readable label stored in metadata for the webhook to use.
    // Format: "Program - MM-DD-YY at H:MM (Location)"
    const sessionLabel = `${sessionObj['Program']} - ${sessionObj['Date (MM-DD-YY)']} at ${sessionObj['Time (24H clock)']} (${sessionObj['Location']})`;

    const fullBaseAmount = Math.round(getSessionCost(sessionObj) * 100);

    // Discount is always recomputed here from the sheet; the client's preview is ignored.
    let appliedCode   = '';
    let discountCents = 0;
    if (couponCode && String(couponCode).trim()) {
      const coupon = await findCoupon(sheets, couponCode, trimmedSessionId);
      if (!coupon) {
        return res.status(400).json({ error: 'Invalid discount code.' });
      }
      appliedCode   = coupon.code;
      discountCents = applyDiscountCents(fullBaseAmount, coupon);
    }

    const baseAmount = fullBaseAmount - discountCents; // discount applies before GST
    const gstAmount  = gstPortionCents(baseAmount);
    const amount     = baseAmount + gstAmount;

    // Store all registration data in PaymentIntent metadata so the webhook can
    // write the spreadsheet row only after payment actually succeeds.
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const paymentIntent = await stripe.paymentIntents.create({
      amount,
      currency:    'cad',
      description: `${sessionObj['Program']} - ${sessionObj['Date (MM-DD-YY)']}`,
      metadata: {
        sessionId:      String(sessionId).trim(),
        sessionLabel,
        sessionEndTime: String(sessionObj['End Time (24H clock)'] || '').trim(),
        player_first: String(player_first).trim(),
        player_last:  String(player_last).trim(),
        level:        String(level || '').trim(),
        birthYear:    String(birth_year).trim(),
        associationTeam:  String(association_team).trim().slice(0, 500),
        competitiveLevel: String(competitive_level).trim().slice(0, 500),
        parent_name:  String(parent_name).trim(),
        phone:        String(phone).trim(),
        email:        String(email).trim(),
        mailList:     mailList === 'true' ? 'true' : 'false',
        timestamp:    new Date().toISOString(),
        baseAmountCents: String(baseAmount),
        gstAmountCents:  String(gstAmount),
        couponCode:      appliedCode,
        discountCents:   String(discountCents),
      },
    });

    return res.status(200).json({ clientSecret: paymentIntent.client_secret });
  } catch (err) {
    console.error('register error:', err);
    return res.status(500).json({ error: 'Server error. Please try again.' });
  }
};
