const { google } = require('googleapis');

const SPREADSHEET_ID      = process.env.GOOGLE_SPREADSHEET_ID;
const DISCOUNT_SHEET      = 'DiscountCodes';

// Stripe rejects charges below CAD 0.50. GST is added on top of the base, so keeping the
// discounted base at or above this floor keeps the total above Stripe's minimum.
const MIN_BASE_CENTS = 50;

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

async function getSheets() {
  const auth = await getAuth().getClient();
  return google.sheets({ version: 'v4', auth });
}

// Sheet layout (tab "DiscountCodes"):
//   Code | SessionIDs | DiscountAmount
// SessionIDs is a comma-separated list of SessionIDs, or the keyword "all". Blank matches
// nothing. DiscountAmount is dollars off the pre-tax price.
//
// Returns { code, discountDollars } or null. Callers must never expose the sheet contents,
// only the result for the single code that was submitted.
async function findCoupon(sheets, code, sessionId) {
  const wanted = String(code || '').trim().toLowerCase();
  const sid    = String(sessionId || '').trim();
  if (!wanted || !sid) return null;

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range:         `${DISCOUNT_SHEET}!A1:C`,
  });
  const rows = res.data.values || [];
  if (rows.length < 2) return null;

  const headers = rows[0].map(h => String(h).trim());
  const col = name => headers.indexOf(name);
  const iCode = col('Code'), iIds = col('SessionIDs'), iAmt = col('DiscountAmount');
  if (iCode < 0 || iIds < 0 || iAmt < 0) return null;

  for (const row of rows.slice(1)) {
    if (String(row[iCode] || '').trim().toLowerCase() !== wanted) continue;

    const ids = String(row[iIds] || '').split(',').map(s => s.trim()).filter(Boolean);
    const applies = ids.some(id => id.toLowerCase() === 'all' || id === sid);
    if (!applies) continue;

    const amount = parseFloat(String(row[iAmt] || '').replace(/[$,\s]/g, ''));
    if (!Number.isFinite(amount) || amount <= 0) continue;

    return { code: String(row[iCode]).trim(), discountDollars: amount };
  }
  return null;
}

// Cents off the base price, capped so the base never drops below MIN_BASE_CENTS.
function applyDiscountCents(baseCents, coupon) {
  if (!coupon) return 0;
  const requested = Math.round(coupon.discountDollars * 100);
  return Math.max(0, Math.min(requested, baseCents - MIN_BASE_CENTS));
}

module.exports = { getSheets, findCoupon, applyDiscountCents };
