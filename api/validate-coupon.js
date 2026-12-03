const { getSheets, findCoupon, applyDiscountCents } = require('./coupons');
const { gstPortionCents } = require('./gst');

const SPREADSHEET_ID  = process.env.GOOGLE_SPREADSHEET_ID;
const DEFAULT_DROPIN_COST = 55;

// Preview only: tells the page what a single submitted code is worth for a session.
// /api/register re-validates independently, so nothing here is trusted for payment.
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { code, sessionId } = req.body || {};
  if (!code || !sessionId || !String(code).trim() || !String(sessionId).trim()) {
    return res.status(400).json({ valid: false, error: 'Enter a discount code.' });
  }

  try {
    const sheets = await getSheets();

    const scheduleRes = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range:         'Schedule!A1:I',
    });
    const rows    = scheduleRes.data.values || [];
    const headers = rows[0] || [];
    const sessionRow = rows.slice(1).find(r => r[headers.indexOf('SessionID')] === String(sessionId).trim());
    if (!sessionRow) {
      return res.status(400).json({ valid: false, error: 'Invalid session.' });
    }
    const rawCost = parseFloat(sessionRow[headers.indexOf('Cost')]);
    const cost    = Number.isFinite(rawCost) && rawCost > 0 ? rawCost : DEFAULT_DROPIN_COST;
    const baseCents = Math.round(cost * 100);

    const coupon = await findCoupon(sheets, code, sessionId);
    if (!coupon) {
      // Slow down guessing; same message for unknown and not-applicable codes.
      await new Promise(r => setTimeout(r, 500));
      return res.status(200).json({ valid: false, error: 'Not valid: this code is invalid or doesn\'t apply to this session.' });
    }

    const discountCents      = applyDiscountCents(baseCents, coupon);
    const discountedBase     = baseCents - discountCents;
    return res.status(200).json({
      valid: true,
      code: coupon.code,
      discountCents,
      discountedBaseCents: discountedBase,
      gstCents: gstPortionCents(discountedBase),
    });
  } catch (err) {
    console.error('validate-coupon error:', err);
    return res.status(500).json({ valid: false, error: 'Server error. Please try again.' });
  }
};
