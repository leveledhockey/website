const { google } = require('googleapis');
const Stripe = require('stripe');
const {
  WINTER_PEP_PROGRAM_CAP,
  WINTER_PEP_AMOUNT,
  getWinterPepCohortByPackageId,
  isWinterPepProgramLabel,
} = require('./winter-pep-config');
const { gstPortionCents } = require('./gst');
const { findCoupon, applyDiscountCents } = require('./coupons');

const REGISTRATIONS_SPREADSHEET_ID = process.env.GOOGLE_REGISTRATIONS_SPREADSHEET_ID;
const SHEET_REGISTRATIONS          = 'Registrations';

// Winter 2027 Power Edge Pro — 10-session package. Two fixed-schedule cohorts (Wednesday
// and Thursday, Oct 7/8 - Dec 16/17, 4:00-4:50 PM) — see winter-pep-config.js.
// A full-program purchase writes an identical row to all 10 sessions of its cohort in
// one webhook call — registration counts are tracked off each cohort's canonical
// session to avoid a 13x overcount.

function getAuth() {
  let raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (raw && raw.startsWith('"') && raw.endsWith('"')) raw = raw.slice(1, -1);
  raw = raw.replace(/\n/g, '\\n');
  const credentials = JSON.parse(raw);
  return new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { packageId, player_first, player_last, level, birth_year, association_team, competitive_level, parent_name, phone, email, mailList, couponCode } = req.body || {};

  const requiredFields = { player_first, player_last, birth_year, association_team, competitive_level, parent_name, phone, email };
  if (Object.values(requiredFields).some(v => !v || !String(v).trim())) {
    return res.status(400).json({ error: 'Missing required fields.' });
  }
  if (!String(email).includes('@')) {
    return res.status(400).json({ error: 'Invalid email address.' });
  }
  const cohort = getWinterPepCohortByPackageId(String(packageId || '').trim());
  if (!cohort) {
    return res.status(400).json({ error: 'Invalid package selection.' });
  }

  try {
    const auth = await getAuth().getClient();
    const sheets = google.sheets({ version: 'v4', auth });

    const regRes = await sheets.spreadsheets.values.get({
      spreadsheetId: REGISTRATIONS_SPREADSHEET_ID,
      range:         `${SHEET_REGISTRATIONS}!B1:C10000`,
    });
    const regRows = (regRes.data.values || []).slice(1);
    const programCount = regRows.filter(row =>
      row[0] === cohort.canonicalSessionId && isWinterPepProgramLabel(row[1])
    ).length;

    if (programCount >= WINTER_PEP_PROGRAM_CAP) {
      return res.status(409).json({ error: 'Sorry, the Winter Program is full.' });
    }

    // Discount is always recomputed here from the sheet; the client's preview is ignored.
    // A code applies to the package if it lists "all" or the cohort's couponKey (e.g. WEDNESDAY_PEP).
    let appliedCode   = '';
    let discountCents = 0;
    if (couponCode && String(couponCode).trim()) {
      const coupon = await findCoupon(sheets, couponCode, cohort.couponKey);
      if (!coupon) {
        return res.status(400).json({ error: 'Invalid discount code.' });
      }
      appliedCode   = coupon.code;
      discountCents = applyDiscountCents(WINTER_PEP_AMOUNT, coupon);
    }

    const baseAmount = WINTER_PEP_AMOUNT - discountCents; // discount applies before GST
    const gstAmount  = gstPortionCents(baseAmount);

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const paymentIntent = await stripe.paymentIntents.create({
      amount:      baseAmount + gstAmount,
      currency:    'cad',
      description: cohort.label,
      metadata: {
        type:         'winter_pep_program',
        packageId:    cohort.packageId,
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
    console.error('winter-pep-register error:', err);
    return res.status(500).json({ error: 'Server error. Please try again.' });
  }
};
