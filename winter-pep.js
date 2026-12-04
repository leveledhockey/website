// Winter 2027 Power Edge Pro program — used by index.html for its Winter PEP section and
// drop-in modal. Two cohorts (Wednesday and Thursday), same 10-week format and price.
// Hard-coded to mirror the session IDs entered into the Schedule sheet
// (PEP_MM-DD-27_16:00) so the drop-in date picker lists the right sessions. The
// per-session drop-in price is NOT hard-coded here — it's read from the Schedule sheet's
// Cost column (see api/schedule.js / api/register.js), defaulting to $55 if left blank.
// Only the 10-session program package rate is fixed (keep in sync with
// api/winter-pep-config.js).

// Shown wherever the Wednesday (advanced) cohort is presented.
const WINTER_PEP_ADVANCED_NOTICE =
  'Advanced program: intended for advanced, competitive hockey players with strong skating ' +
  'fundamentals, puck control, and the ability to execute drills at a high pace. Players who ' +
  'do not meet the recommended skill level should contact us before registering.';

const WINTER_PEP_COHORTS = [
  {
    packageId:     'winter-pep-2027',
    day:           'Wednesday',
    dayPlural:     'Wednesdays',
    time:          '4:00–4:50 PM',
    ageGroup:      'U13–U18 · Advanced / Competitive',
    ageNote:       'Contact us before registering if unsure of the skill level',
    advanced:      true,
    dates: [
      'Jan 6', 'Jan 13', 'Jan 20', 'Jan 27', 'Feb 3',
      'Feb 10', 'Feb 17', 'Feb 24', 'Mar 3', 'Mar 10',
    ],
    // Matches the SessionID column written into the Schedule sheet for each date.
    sessionIds: [
      'PEP_01-06-27_16:00', 'PEP_01-13-27_16:00', 'PEP_01-20-27_16:00', 'PEP_01-27-27_16:00',
      'PEP_02-03-27_16:00', 'PEP_02-10-27_16:00', 'PEP_02-17-27_16:00', 'PEP_02-24-27_16:00',
      'PEP_03-03-27_16:00', 'PEP_03-10-27_16:00',
    ],
  },
  {
    packageId:     'winter-pep-2027-thu',
    day:           'Thursday',
    dayPlural:     'Thursdays',
    time:          '4:00–4:50 PM',
    ageGroup:      'U9–U11',
    ageNote:       '',
    advanced:      false,
    dates: [
      'Jan 7', 'Jan 14', 'Jan 21', 'Jan 28', 'Feb 4',
      'Feb 11', 'Feb 18', 'Feb 25', 'Mar 4', 'Mar 11',
    ],
    sessionIds: [
      'PEP_01-07-27_16:00', 'PEP_01-14-27_16:00', 'PEP_01-21-27_16:00', 'PEP_01-28-27_16:00',
      'PEP_02-04-27_16:00', 'PEP_02-11-27_16:00', 'PEP_02-18-27_16:00', 'PEP_02-25-27_16:00',
      'PEP_03-04-27_16:00', 'PEP_03-11-27_16:00',
    ],
  },
];

// Shared across every cohort. Age eligibility differs by cohort — see ageGroup/ageNote
// on each entry in WINTER_PEP_COHORTS above.
const WINTER_PEP_PROGRAM = {
  name:          'Winter 2027 Power Edge Pro',
  shortName:     'Winter PEP Program',
  location:      'Scotia Barn Burnaby',
  sessionsCount: 10,
  programRate:   630,
  amountCents:   63000,
};

const WINTER_PEP_SESSION_ID_SET = new Set(WINTER_PEP_COHORTS.flatMap(c => c.sessionIds));

const WINTER_PEP_SESSION_TO_COHORT = new Map();
WINTER_PEP_COHORTS.forEach(cohort => {
  cohort.sessionIds.forEach(id => WINTER_PEP_SESSION_TO_COHORT.set(id, cohort));
});

function isWinterPepSession(sessionId) {
  return WINTER_PEP_SESSION_ID_SET.has(sessionId);
}

function getWinterPepCohortForSession(sessionId) {
  return WINTER_PEP_SESSION_TO_COHORT.get(sessionId) || null;
}

function getWinterPepCohortByPackageId(packageId) {
  return WINTER_PEP_COHORTS.find(c => c.packageId === packageId) || null;
}

// Pairs each session ID with its display date and cohort, for building a date picker
// across every cohort (e.g. the drop-in session select).
function getWinterPepSessionOptions() {
  return WINTER_PEP_COHORTS.flatMap(cohort =>
    cohort.sessionIds.map((sessionId, i) => ({
      sessionId,
      date:   cohort.dates[i],
      cohort,
    }))
  );
}
