/**
 * The 13 personas of docs/testing/learner-journey-scenarios.md (section 4), as event scripts.
 *
 * - `practice(day)` gives the quizzes completed that day (catalogue section 3); each practice day is
 *   also a sign-in, and the first sign-in of the day runs GET /api/alerts.
 * - `script` holds the other dated events (time of day in SAST): extra visits, report uploads with
 *   marks, snoozes, festive-plan switches.
 * - `rollover[year]` is how the persona answers "Did you pass?" when the dialog shows at their first
 *   sign-in of that school year, and which subjects they change in the picker.
 */
import { dayKey } from '../../lib/quest.ts';
import { TERMS, PUBLIC_HOLIDAYS } from '../../lib/school-calendar.ts';

export const FIRST_DAY = '2023-12-01';
export const LAST_DAY = '2027-01-25';

const ENG = 'English Home Language';
const ZUL = 'isiZulu First Additional Language';
const LO = 'Life Orientation';
const MATH = 'Mathematics';
const MLIT = 'Mathematical Literacy';
const PHSC = 'Physical Sciences';
const LFSC = 'Life Sciences';
const ACCN = 'Accounting';
const GEOG = 'Geography';
const HIST = 'History';
const BSTD = 'Business Studies';
const TOUR = 'Tourism';

export function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - yearStart) / 86_400_000 + 1) / 7);
}
const between = (k, a, b) => k >= a && k <= b;
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86_400_000);
const publicHolidayDays = new Set(PUBLIC_HOLIDAYS.flatMap((h) => [h.date, h.observed_date]));
const termEnd = (year, term) => TERMS.find((t) => t.year === year && t.term === term).end;

/** Marks for a report: the base marks, raised by `rise` points. */
const marks = (base, rise = 0) => Object.fromEntries(Object.entries(base).map(([k, v]) => [k, Math.min(95, v + rise)]));
const upload = (time, term, m, file) => ({ time, type: 'upload', term, marks: m, file });

// --- P1: steady progresser --------------------------------------------------------------------
const P1_SUBJECTS = [ENG, ZUL, LO, MATH, PHSC, GEOG, HIST];
const P1_BASE = { [ENG]: 68, [ZUL]: 72, [LO]: 80, [MATH]: 62, [PHSC]: 60, [GEOG]: 70, [HIST]: 66 };
const p1Script = {};
let rise = 0;
for (const year of [2024, 2025, 2026]) {
  for (const term of year === 2026 ? [1, 2, 3] : [1, 2, 3, 4]) {
    (p1Script[termEnd(year, term)] ??= []).push(upload('18:00', `Term ${term}`, marks(P1_BASE, rise), `P1 ${year} T${term}`));
    rise += 1;
  }
}
(p1Script['2027-01-12'] ??= []).push(upload('18:00', 'NSC results', marks(P1_BASE, 12), 'P1 NSC statement'));

// --- P2: struggling learner -------------------------------------------------------------------
const P2_SUBJECTS = [ENG, ZUL, LO, MLIT, GEOG, HIST, LFSC];
const P2_2024_T4 = { [ENG]: 35, [ZUL]: 42, [LO]: 55, [MLIT]: 38, [GEOG]: 33, [HIST]: 31, [LFSC]: 36 };
const P2_2025_T4 = { [ENG]: 45, [ZUL]: 46, [LO]: 60, [MLIT]: 41, [GEOG]: 38, [HIST]: 35, [LFSC]: 40 };
const p2Paused = (k) => between(k, '2024-05-01', '2024-08-31') || between(k, '2025-02-01', '2025-04-30') || between(k, '2026-08-01', '2026-10-31');

// --- P3: fast catch-up ------------------------------------------------------------------------
const P3_SUBJECTS = [ENG, ZUL, LO, MATH, PHSC, ACCN, LFSC];
const P3_2024_T3 = { [PHSC]: 35, [MATH]: 38, [ACCN]: 41, [LFSC]: 45, [ZUL]: 48, [ENG]: 52, [LO]: 50 };
const P3_2024_T4 = { [ENG]: 55, [ZUL]: 50, [LFSC]: 52, [LO]: 60, [MATH]: 42, [PHSC]: 40, [ACCN]: 44 };
const p3Base2025 = { [ENG]: 56, [ZUL]: 52, [LFSC]: 54, [LO]: 62, [MATH]: 45, [PHSC]: 43, [GEOG]: 47 };
const p3Script = {
  '2024-11-06': [upload('16:30', 'Term 3', P3_2024_T3, 'P3 2024 T3')],
  [termEnd(2024, 4)]: [upload('18:00', 'Term 4', P3_2024_T4, 'P3 2024 T4')],
};
rise = 0;
for (const year of [2025, 2026]) {
  for (const term of year === 2026 ? [1, 2, 3] : [1, 2, 3, 4]) {
    (p3Script[termEnd(year, term)] ??= []).push(upload('18:00', year === 2025 && term === 4 ? 'Final Exam' : `Term ${term}`, marks(p3Base2025, rise), `P3 ${year} T${term}`));
    rise += 4;
  }
}
(p3Script['2027-01-12'] ??= []).push(upload('18:00', 'NSC results', marks(p3Base2025, 30), 'P3 NSC statement'));
const p3Score = (k) => (k < '2025-01-01' ? 5 : k < '2025-07-01' ? 6 : k < '2026-01-01' ? 7 : 8);

const DEFAULT_SUBJECTS = [ENG, ZUL, LO, MATH, PHSC, GEOG, LFSC];

export const PERSONAS = [
  {
    id: 'P1', name: 'Steady progresser',
    signUp: { at: '2023-12-15T16:00', grade: 10, subjects: P1_SUBJECTS, gradeYear: 'next' },
    practice: (d, k) => (k >= '2023-12-15' && ([1, 2, 3, 4].includes(d.getDay()) || (d.getDay() === 6 && isoWeek(d) % 2 === 0)) ? [{ time: '17:30', score: 7 }] : []),
    script: p1Script,
    // P1 wants Grade 10 in 2024, 11 in 2025, 12 in 2026; if asked in 2024 they "repeat" to stay in Grade 10 (P1-09).
    rollover: { 2024: { passed: false }, 2025: { passed: true }, 2026: { passed: true } },
  },
  {
    id: 'P2', name: 'Struggling learner',
    signUp: { at: '2024-01-20T10:00', grade: 10, subjects: P2_SUBJECTS },
    practice: (d, k) => (k >= '2024-01-20' && !p2Paused(k) && (d.getDay() === 2 || (d.getDay() === 6 && isoWeek(d) % 3 === 0)) ? [{ time: '17:30', score: 4 }] : []),
    script: {
      '2024-10-01': [{ time: '19:00', type: 'snooze' }],
      '2024-11-30': [{ time: '12:00', type: 'visit' }],
      '2024-12-11': [{ time: '19:00', type: 'visit' }],
      '2024-12-12': [{ time: '19:00', type: 'snooze' }],
      '2024-12-17': [upload('17:00', 'Term 4', P2_2024_T4, 'P2 2024 T4'), { time: '17:15', type: 'prefs', prefs: { repeating: true } }],
      '2025-12-10': [{ time: '19:00', type: 'visit' }],
      '2025-12-16': [{ time: '19:00', type: 'snooze' }],
      '2026-01-20': [{ time: '19:00', type: 'snooze' }],
      '2026-02-10': [upload('18:30', 'Term 4', P2_2025_T4, 'P2 2025 T4')],
      '2026-10-06': [{ time: '19:00', type: 'visit' }],
      '2026-11-03': [{ time: '19:00', type: 'snooze' }],
      '2026-11-24': [{ time: '19:00', type: 'snooze' }],
      '2026-12-09': [{ time: '19:00', type: 'visit' }],
      '2026-12-15': [{ time: '19:00', type: 'snooze' }],
    },
    // Fails Grade 10 in 2024 and repeats it; passes Grade 10 (2025) and Grade 11 (2026).
    rollover: { 2025: { passed: false }, 2026: { passed: true }, 2027: { passed: true } },
    // P2 switches the 2024 plan to "repeating" and switches it back for later years.
    prefsReset: { '2025-11-01': { repeating: false } },
  },
  {
    id: 'P3', name: 'Fast catch-up',
    signUp: { at: '2024-11-06T16:00', grade: 10, subjects: P3_SUBJECTS, marks: P3_2024_T3 },
    practice: (d, k) => {
      if (k < '2024-11-06') return [];
      const n = daysBetween('2024-11-06', k);
      const holidayBurst = (k.slice(5) >= '12-15' || k.slice(5) <= '01-10');
      return n % 14 < 10 || holidayBurst ? [{ time: '17:30', score: p3Score(k) }, { time: '18:30', score: p3Score(k) }] : [];
    },
    script: p3Script,
    rollover: { 2025: { passed: true, drop: [ACCN], add: [GEOG] }, 2026: { passed: true } },
  },
  {
    id: 'E1', name: 'Joins in Grade 11 Term 1 with no report',
    signUp: { at: '2026-02-02T16:00', grade: 11, subjects: DEFAULT_SUBJECTS },
    practice: (d, k) => (k >= '2026-02-02' && [1, 3, 5].includes(d.getDay()) ? [{ time: '17:30', score: 5 }] : []),
    script: { '2026-02-05': [{ time: '19:00', type: 'snooze' }] },
    rollover: { 2027: { passed: true } },
  },
  {
    id: 'E2', name: 'Joins in Grade 12 Term 3 (trials)',
    signUp: { at: '2026-08-17T16:00', grade: 12, subjects: [ENG, ZUL, LO, MLIT, GEOG, HIST, LFSC] },
    practice: (d, k) => (between(k, '2026-08-17', '2026-11-26') && d.getDay() >= 1 && d.getDay() <= 5 ? [{ time: '17:30', score: 7 }, { time: '18:30', score: 7 }] : []),
    script: {
      '2026-09-23': [upload('18:00', 'Term 3', { [ENG]: 61, [ZUL]: 66, [LO]: 75, [MLIT]: 58, [GEOG]: 55, [HIST]: 60, [LFSC]: 52 }, 'E2 trials')],
      '2026-09-29': [{ time: '19:00', type: 'visit' }],
      '2026-12-03': [{ time: '19:00', type: 'visit' }],
      '2026-12-09': [{ time: '19:00', type: 'visit' }],
      '2027-01-12': [upload('18:00', 'NSC results', { [ENG]: 64, [ZUL]: 70, [LO]: 78, [MLIT]: 61, [GEOG]: 58, [HIST]: 62, [LFSC]: 55 }, 'E2 NSC statement')],
      '2027-01-13': [{ time: '19:00', type: 'visit' }],
      '2027-01-25': [{ time: '19:00', type: 'visit' }],
    },
    rollover: {},
  },
  {
    id: 'E3', name: 'Joins in Grade 12 after the last NSC paper',
    signUp: { at: '2026-11-30T16:00', grade: 12, subjects: DEFAULT_SUBJECTS },
    practice: (d, k) => (k >= '2026-11-30' && d.getDay() === 1 ? [{ time: '17:30', score: 6 }] : []),
    script: { '2027-01-12': [{ time: '19:00', type: 'visit' }] },
    rollover: {},
  },
  {
    id: 'E4', name: 'Changes subjects at both rollovers',
    signUp: { at: '2024-02-01T16:00', grade: 10, subjects: [ENG, ZUL, LO, MATH, GEOG, BSTD, LFSC] },
    practice: (d, k) => (k >= '2024-02-01' && [2, 4].includes(d.getDay()) ? [{ time: '17:30', score: 6 }] : []),
    script: { '2025-01-15': [{ time: '07:00', type: 'visit' }], '2026-01-14': [{ time: '07:00', type: 'visit' }] },
    rollover: { 2025: { passed: true, drop: [MATH], add: [MLIT] }, 2026: { passed: true, drop: [GEOG], add: [TOUR] } },
  },
  {
    id: 'E5', name: 'Never uploads a report',
    signUp: { at: '2026-02-02T16:00', grade: 10, subjects: DEFAULT_SUBJECTS },
    practice: (d, k) => (k >= '2026-02-02' && d.getDay() === 3 ? [{ time: '17:30', score: 6 }] : []),
    script: { '2026-12-09': [{ time: '19:00', type: 'visit' }] },
    rollover: { 2027: { passed: true } },
  },
  {
    id: 'E6', name: 'Inactive for a whole term',
    signUp: { at: '2026-01-14T07:30', grade: 11, subjects: DEFAULT_SUBJECTS },
    practice: (d, k) => (k >= '2026-01-14' && d.getDay() >= 1 && d.getDay() <= 5 && !between(k, '2026-04-08', '2026-07-20') ? [{ time: '17:30', score: 6 }] : []),
    script: {},
    rollover: { 2027: { passed: true } },
  },
  {
    id: 'E7', name: 'Weekends and public holidays only',
    signUp: { at: '2026-01-14T07:30', grade: 10, subjects: DEFAULT_SUBJECTS },
    practice: (d, k) => (k >= '2026-01-14' && (d.getDay() === 0 || d.getDay() === 6 || publicHolidayDays.has(k)) ? [{ time: '17:30', score: 6 }] : []),
    script: {},
    rollover: { 2027: { passed: true } },
  },
  {
    id: 'E8', name: 'Across midnight on a Sunday holiday',
    signUp: { at: '2026-08-01T10:00', grade: 11, subjects: DEFAULT_SUBJECTS },
    practice: (d, k) => ({ '2026-08-08': [{ time: '18:00', score: 8 }], '2026-08-09': [{ time: '23:50', score: 8 }], '2026-08-10': [{ time: '00:10', score: 8 }] }[k] || []),
    script: { '2026-12-09': [{ time: '00:30', type: 'visit' }] },
    rollover: { 2027: { passed: true } },
  },
  {
    id: 'E9', name: 'Account created on 1 January',
    signUp: { at: '2027-01-01T10:00', grade: 11, subjects: DEFAULT_SUBJECTS },
    practice: (d, k) => (k >= '2027-01-01' ? [{ time: '17:30', score: 6 }] : []),
    script: {},
    rollover: { 2027: { passed: true } },
  },
  {
    id: 'E10', name: 'Independent school (closes 4 Dec, reopens 20 Jan)',
    signUp: { at: '2026-01-14T07:30', grade: 11, subjects: DEFAULT_SUBJECTS },
    practice: (d, k) => (k >= '2026-01-14' && [1, 2, 3, 4].includes(d.getDay()) ? [{ time: '17:30', score: 7 }] : []),
    script: { '2026-12-04': [{ time: '19:00', type: 'visit' }] },
    rollover: { 2027: { passed: true } },
  },
];

export { dayKey };
