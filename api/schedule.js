const { google } = require('googleapis');
const {
  WINTER_PEP_PROGRAM_CAP,
  WINTER_PEP_DROPIN_CAP,
  WINTER_PEP_SESSION_IDS,
  isWinterPepSession,
  getWinterPepCohortForSession,
  isWinterPepProgramLabel,
} = require('./winter-pep-config');

const SPREADSHEET_ID               = process.env.GOOGLE_SPREADSHEET_ID;
const REGISTRATIONS_SPREADSHEET_ID = process.env.GOOGLE_REGISTRATIONS_SPREADSHEET_ID;
const SCHEDULE_SHEET               = 'Schedule';

// Winter 2027 Power Edge Pro — hard capacity partition, no sheet changes: a program
// registration is told apart from a drop-in registration by the sessionLabel text each
// write already stores (col C). For those sessions spotsRemaining is the drop-in pool
// only (WINTER_PEP_DROPIN_CAP minus drop-in registrations), and the response also carries
// the cohort's remaining full-program seats. Every other session reports "Max
// Participants" minus the number of registrations against that session ID.

const DEFAULT_DROPIN_COST = 55; // CAD, used when a Schedule row leaves Cost blank

function getSessionCost(obj) {
  const raw = parseFloat(obj['Cost']);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_DROPIN_COST;
}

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
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const auth = await getAuth().getClient();
    const sheets = google.sheets({ version: 'v4', auth });

    // Fetch the unified schedule sheet and registrations in parallel.
    const [scheduleData, regData] = await Promise.all([
      sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range:         `${SCHEDULE_SHEET}!A1:I`,
      }),
      sheets.spreadsheets.values.get({
        spreadsheetId: REGISTRATIONS_SPREADSHEET_ID,
        range:         'Registrations!B1:C10000',
      }),
    ]);

    // Build a map of sessionId → registration count. Every row present is approved.
    const regRows = (regData.data.values || []).slice(1);
    const regCountMap = {};
    const winterPepDropinCountMap = {};
    const winterPepProgramCountByPackage = {};
    regRows.forEach(row => {
      const sessionId = row[0] || '';
      const label     = row[1] || '';
      if (!sessionId) return;

      regCountMap[sessionId] = (regCountMap[sessionId] || 0) + 1;

      if (WINTER_PEP_SESSION_IDS.has(sessionId)) {
        if (isWinterPepProgramLabel(label)) {
          // One full-program purchase writes an identical row to all 10 sessions of its
          // cohort — count it once, off that cohort's canonical session, to avoid a
          // 10x overcount.
          const cohort = getWinterPepCohortForSession(sessionId);
          if (cohort && sessionId === cohort.canonicalSessionId) {
            winterPepProgramCountByPackage[cohort.packageId] =
              (winterPepProgramCountByPackage[cohort.packageId] || 0) + 1;
          }
        } else {
          winterPepDropinCountMap[sessionId] = (winterPepDropinCountMap[sessionId] || 0) + 1;
        }
      }
    });

    const scheduleRows = scheduleData.data.values || [];
    if (scheduleRows.length < 2) {
      res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate');
      return res.status(200).json([]);
    }

    const headers = scheduleRows[0];
    const result  = [];

    scheduleRows.slice(1).forEach(row => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = row[i] || ''; });

      if (!obj['SessionID']) return;

      const maxParticipants = parseInt(obj['Max Participants'], 10) || 0;
      const registered      = regCountMap[obj['SessionID']] || 0;
      const isWinterPep     = isWinterPepSession(obj['SessionID']);
      const winterPepCohort = isWinterPep ? getWinterPepCohortForSession(obj['SessionID']) : null;
      const spotsRemaining  = isWinterPep
        ? Math.max(0, WINTER_PEP_DROPIN_CAP - (winterPepDropinCountMap[obj['SessionID']] || 0))
        : Math.max(0, maxParticipants - registered);

      const sessionResult = {
        sessionId:          obj['SessionID'],
        Program:            obj['Program'],
        Date:               obj['Date (MM-DD-YY)'],
        Time:               obj['Time (24H clock)'],
        EndTime:            obj['End Time (24H clock)'],
        Location:           obj['Location'],
        'Max Participants': obj['Max Participants'],
        'Age Group':        obj['Age Group'],
        Cost:               getSessionCost(obj),
        spotsRemaining,
      };

      if (isWinterPep && winterPepCohort) {
        sessionResult.winterPepPackageId = winterPepCohort.packageId;
        sessionResult.winterPepProgramSpotsRemaining = Math.max(
          0,
          WINTER_PEP_PROGRAM_CAP - (winterPepProgramCountByPackage[winterPepCohort.packageId] || 0),
        );
      }

      result.push(sessionResult);
    });

    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate');
    return res.status(200).json(result);
  } catch (err) {
    console.error('schedule error:', err);
    return res.status(500).json({ error: 'Failed to load schedule' });
  }
};
