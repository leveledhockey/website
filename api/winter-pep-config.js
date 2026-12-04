// Shared Winter 2027 Power Edge Pro config — required by api/schedule.js, api/register.js,
// api/winter-pep-register.js, and api/stripe-webhook.js so every endpoint that needs to
// recognize a Winter PEP session, or process a full-program purchase, agrees on the same
// set of cohorts (currently Wednesday and Thursday).
//
// IMPORTANT: WED_LABEL below is written verbatim (via handleWinterPepProgram in
// stripe-webhook.js) into the "Session Label" column of already-existing Registrations
// rows for the Wednesday cohort. Do not change it once registrations exist —
// isWinterPepProgramLabel() below matches historical rows with startsWith(), and changing
// it later would make existing full-program registrations get miscounted as drop-ins.
const WED_LABEL = 'Winter 2027 Power Edge Pro — 10-Session Program';

const WINTER_PEP_TIME          = '16:00';
const WINTER_PEP_DURATION_MIN  = 50;
const WINTER_PEP_LOCATION      = 'Scotia Barn Burnaby';
const WINTER_PEP_PROGRAM_CAP   = 14;   // full-program seats per cohort, per session
const WINTER_PEP_DROPIN_CAP    = 4;    // drop-in seats per session
const WINTER_PEP_AMOUNT        = 63000; // $630.00 CAD pre-tax, per cohort — GST is added
                                       // on top when the PaymentIntent is created (see
                                       // winter-pep-register.js / gst.js)

function winterPepSessionId(mmddyy) {
  return `PEP_${mmddyy}_${WINTER_PEP_TIME}`;
}

const WINTER_PEP_COHORTS = [
  {
    packageId: 'winter-pep-2027',
    day:       'Wednesday',
    couponKey: 'WEDNESDAY_PEP', // SessionIDs value in the DiscountCodes sheet that targets this program
    label:     WED_LABEL,
    dates: [
      '01-06-27', '01-13-27', '01-20-27', '01-27-27', '02-03-27',
      '02-10-27', '02-17-27', '02-24-27', '03-03-27', '03-10-27',
    ],
  },
  {
    packageId: 'winter-pep-2027-thu',
    day:       'Thursday',
    couponKey: 'THURSDAY_PEP',
    label:     `${WED_LABEL} (Thursday)`,
    dates: [
      '01-07-27', '01-14-27', '01-21-27', '01-28-27', '02-04-27',
      '02-11-27', '02-18-27', '02-25-27', '03-04-27', '03-11-27',
    ],
  },
];

WINTER_PEP_COHORTS.forEach(cohort => {
  cohort.sessionIds        = cohort.dates.map(winterPepSessionId);
  cohort.canonicalSessionId = cohort.sessionIds[0];
});

const WINTER_PEP_SESSION_IDS = new Set(WINTER_PEP_COHORTS.flatMap(c => c.sessionIds));

const SESSION_ID_TO_COHORT = new Map();
WINTER_PEP_COHORTS.forEach(cohort => {
  cohort.sessionIds.forEach(id => SESSION_ID_TO_COHORT.set(id, cohort));
});

function isWinterPepSession(sessionId) {
  return WINTER_PEP_SESSION_IDS.has(sessionId);
}

function getWinterPepCohortForSession(sessionId) {
  return SESSION_ID_TO_COHORT.get(sessionId) || null;
}

function getWinterPepCohortByPackageId(packageId) {
  return WINTER_PEP_COHORTS.find(c => c.packageId === packageId) || null;
}

// Every cohort's label starts with WED_LABEL (the Thursday one appends " (Thursday)"),
// so a single startsWith check identifies any full-program row regardless of cohort.
function isWinterPepProgramLabel(label) {
  return String(label || '').startsWith(WED_LABEL);
}

module.exports = {
  WINTER_PEP_TIME,
  WINTER_PEP_DURATION_MIN,
  WINTER_PEP_LOCATION,
  WINTER_PEP_PROGRAM_CAP,
  WINTER_PEP_DROPIN_CAP,
  WINTER_PEP_AMOUNT,
  WINTER_PEP_COHORTS,
  WINTER_PEP_SESSION_IDS,
  winterPepSessionId,
  isWinterPepSession,
  getWinterPepCohortForSession,
  getWinterPepCohortByPackageId,
  isWinterPepProgramLabel,
};
