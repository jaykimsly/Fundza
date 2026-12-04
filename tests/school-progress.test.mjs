import test from 'node:test';
import assert from 'node:assert/strict';
import { ACADEMIC_YEARS, SCHOOL_HOLIDAYS, PUBLIC_HOLIDAYS, TERMS } from '../lib/school-calendar.ts';
import {
  rolloverPrompt, carryOverSubjects, reportPrompt, reportAcademicYear, reportShowsPass, snoozeUntil,
  festiveBreak, holidayStudyDays, spreadSessions, festiveSessions, MIN_SUBJECTS, rolloverErrorMessage, gradeYearErrorMessage, gradeInSchoolYear,
} from '../lib/school-progress.ts';
import { gradeYearChoice, signUpSchoolYear } from '../lib/school-calendar.ts';

const day = (iso) => new Date(`${iso}T09:00:00`);
const years = ACADEMIC_YEARS;
const terms = TERMS;
const enrolled = (academic_year, grade, extra = {}) => ({ academic_year, grade, passed: null, confirmed_at: '2026-12-01T00:00:00Z', ...extra });

// --- Rollover eligibility --------------------------------------------------------------------

test('rollover: not asked before learners_start of the new year', () => {
  assert.equal(rolloverPrompt({ enrolments: [enrolled(2026, 10)], currentGrade: 10, today: day('2027-01-12'), years }), null);
});

test('rollover: Grade 10 and 11 are asked on learners_start when their latest year is earlier', () => {
  for (const grade of [10, 11]) {
    const p = rolloverPrompt({ enrolments: [enrolled(2026, grade)], currentGrade: grade, today: day('2027-01-13'), years });
    assert.deepEqual(p, { year: 2027, fromGrade: grade, step: 'ask', toGrade: null, passed: null, verified: true, missed: false });
  }
  assert.equal(rolloverPrompt({ enrolments: [enrolled(2026, 10)], currentGrade: 10, today: day('2027-03-01'), years })?.step, 'ask');
});

test('rollover: a school year with no sign-in is asked about first, oldest first (B15)', () => {
  // Grade 10 in 2025, no sign-in in 2026: "In 2026, did you pass to Grade 11?" before 2027's question.
  const p = rolloverPrompt({ enrolments: [enrolled(2025, 10)], currentGrade: 10, today: day('2027-01-20'), years });
  assert.deepEqual(p, { year: 2026, fromGrade: 10, step: 'ask', toGrade: null, passed: null, verified: true, missed: true });
  const after = rolloverPrompt({ enrolments: [enrolled(2025, 10), enrolled(2026, 11, { passed: true })], currentGrade: 10, today: day('2027-01-20'), years });
  assert.deepEqual([after.year, after.fromGrade, after.missed], [2027, 11, false]);
  // No enrolment rows: the year they joined counts as their latest year.
  assert.equal(rolloverPrompt({ enrolments: [], currentGrade: 10, joinedAt: '2025-03-01T08:00:00Z', today: day('2027-01-20'), years })?.year, 2026);
  // Reaching Grade 12 in the missed year ends the rollover; the matric stages take over.
  assert.equal(rolloverPrompt({ enrolments: [enrolled(2025, 11), enrolled(2026, 12, { passed: true })], currentGrade: 11, today: day('2027-01-20'), years }), null);
  // Without the missed-year RPC (its migration not applied) the dialog asks for this year only, as before.
  assert.deepEqual(rolloverPrompt({ enrolments: [enrolled(2025, 10)], currentGrade: 10, today: day('2027-01-20'), years, askMissedYears: false })?.year, 2027);
});

test('rollover: Grade 12 is never asked', () => {
  assert.equal(rolloverPrompt({ enrolments: [enrolled(2026, 12)], currentGrade: 12, today: day('2027-01-20'), years }), null);
});

test('rollover: not asked again once this year is confirmed', () => {
  const enrolments = [enrolled(2026, 10), enrolled(2027, 11, { passed: true, confirmed_at: '2027-01-14T07:00:00Z' })];
  assert.equal(rolloverPrompt({ enrolments, currentGrade: 11, today: day('2027-01-20'), years }), null);
});

test('rollover: confirmed as repeating is also final', () => {
  const enrolments = [enrolled(2026, 10), enrolled(2027, 10, { passed: false, confirmed_at: '2027-01-14T07:00:00Z' })];
  assert.equal(rolloverPrompt({ enrolments, currentGrade: 10, today: day('2027-02-01'), years }), null);
});

test('rollover: an answer without saved subjects resumes at the subject picker', () => {
  const up = rolloverPrompt({ enrolments: [enrolled(2026, 10), { academic_year: 2027, grade: 11, passed: true, confirmed_at: null }], currentGrade: 10, today: day('2027-01-15'), years });
  assert.equal(up?.step, 'subjects');
  assert.equal(up?.toGrade, 11);
  const repeat = rolloverPrompt({ enrolments: [enrolled(2026, 11), { academic_year: 2027, grade: 11, passed: false, confirmed_at: null }], currentGrade: 11, today: day('2027-01-15'), years });
  assert.equal(repeat?.step, 'subjects');
  assert.equal(repeat?.toGrade, 11);
  assert.equal(repeat?.passed, false);
});

test('rollover: learners without enrolments use when they joined', () => {
  assert.equal(rolloverPrompt({ enrolments: [], currentGrade: 10, joinedAt: '2026-06-01T08:00:00Z', today: day('2027-01-13'), years })?.fromGrade, 10);
  assert.equal(rolloverPrompt({ enrolments: [], currentGrade: 10, joinedAt: '2027-01-13T08:00:00Z', today: day('2027-01-14'), years }), null);
  assert.equal(rolloverPrompt({ enrolments: [], currentGrade: 10, joinedAt: null, today: day('2027-01-14'), years }), null);
});

test('rollover: a learner who signed up in the holidays for the year just ended is asked in January', () => {
  const p = rolloverPrompt({ enrolments: [enrolled(2026, 11, { confirmed_at: '2026-12-20T10:00:00Z' })], currentGrade: 11, today: day('2027-01-13'), years });
  assert.equal(p?.fromGrade, 11);
});

// --- Subject carry-over ----------------------------------------------------------------------

test('carry-over matches subjects by name across grades and adds compulsory ones', () => {
  const previous = [
    { id: 'g10-math', name: 'Mathematics' },
    { id: 'g10-eng', name: 'English FAL' },
    { id: 'g10-phys', name: 'Physical Sciences (Grade 10)' },
    { id: 'g10-dance', name: 'Dance Studies' },
  ];
  const catalogue = [
    { id: 'g11-lo', name: 'Life Orientation', is_compulsory: true },
    { id: 'g11-math', name: 'Mathematics', is_compulsory: false },
    { id: 'g11-eng', name: 'English First Additional Language', is_compulsory: false },
    { id: 'g11-phys', name: 'Physical Sciences', is_compulsory: false },
    { id: 'g11-acc', name: 'Accounting', is_compulsory: false },
  ];
  const r = carryOverSubjects(previous, catalogue);
  assert.deepEqual(r.selected, ['g11-lo', 'g11-math', 'g11-eng', 'g11-phys']);
  assert.deepEqual(r.matches.map((m) => [m.from.id, m.to.id]), [['g10-math', 'g11-math'], ['g10-eng', 'g11-eng'], ['g10-phys', 'g11-phys']]);
  assert.deepEqual(r.unmatched.map((u) => u.id), ['g10-dance']);
});

test('carry-over keeps Mathematics and Mathematical Literacy apart', () => {
  const r = carryOverSubjects([{ id: 'a', name: 'Mathematical Literacy' }], [{ id: 'b', name: 'Mathematics' }, { id: 'c', name: 'Mathematical Literacy' }]);
  assert.deepEqual(r.selected, ['c']);
});

// --- Report prompt per date ------------------------------------------------------------------

const g10 = [enrolled(2026, 10)];

test('3 Dec 2026 (Term 4, before closing day): ask for the 2026 Term 3 report, remind on 9 Dec', () => {
  const p = reportPrompt({ currentGrade: 10, enrolments: g10, uploads: [], today: day('2026-12-03'), years, terms });
  assert.deepEqual(p, { academicYear: 2026, term: 3, grade: 10, reason: 'term3_now', closingDay: '2026-12-09', snoozedUntil: null, verified: true });
});

test('3 Dec 2026: no prompt once the Term 3 report is uploaded', () => {
  assert.equal(reportPrompt({ currentGrade: 10, enrolments: g10, uploads: [{ term: 'Term 3', academic_year: 2026 }], today: day('2026-12-03'), years, terms }), null);
});

test('9 Dec 2026 (closing day): ask for the Term 4 report', () => {
  assert.equal(reportPrompt({ currentGrade: 10, enrolments: g10, uploads: [], today: day('2026-12-09'), years, terms })?.term, 4);
});

test('a learner who uploaded Term 3 early is still asked for Term 4 on closing day (B2)', () => {
  const term3 = [{ term: 'Term 3', academic_year: 2026 }];
  // Nothing to ask during Term 4, so no Term 3 alert either...
  assert.equal(reportPrompt({ currentGrade: 10, enrolments: g10, uploads: term3, today: day('2026-12-03'), years, terms }), null);
  // ...but closing day asks for the Term 4 report, which drafts the "School closes today" alert.
  const p = reportPrompt({ currentGrade: 10, enrolments: g10, uploads: term3, today: day('2026-12-09'), years, terms });
  assert.equal(p?.term, 4);
  assert.equal(p?.closingDay, '2026-12-09');
  assert.equal(p?.snoozedUntil, null);
});

test('10 Dec 2026 (holidays): ask for the 2026 Term 4 report under Grade 10', () => {
  const p = reportPrompt({ currentGrade: 10, enrolments: g10, uploads: [{ term: 'Term 3', academic_year: 2026 }], today: day('2026-12-10'), years, terms });
  assert.deepEqual(p, { academicYear: 2026, term: 4, grade: 10, reason: 'term4_after_close', closingDay: '2026-12-09', snoozedUntil: null, verified: true });
});

test('20 Jan 2027 (Term 1): still ask for the 2026 Term 4 report under the grade they were then', () => {
  const rolled = [...g10, enrolled(2027, 11, { passed: true, confirmed_at: '2027-01-14T07:00:00Z' })];
  const p = reportPrompt({ currentGrade: 11, enrolments: rolled, uploads: [], today: day('2027-01-20'), years, terms });
  assert.equal(p?.academicYear, 2026);
  assert.equal(p?.term, 4);
  assert.equal(p?.grade, 10);
});

test('20 Jan 2027: a Grade 11 who moved up to Grade 12 is asked for their Grade 11 report', () => {
  const rolled = [enrolled(2026, 11), enrolled(2027, 12, { passed: true, confirmed_at: '2027-01-14T07:00:00Z' })];
  assert.equal(reportPrompt({ currentGrade: 12, enrolments: rolled, uploads: [], today: day('2027-01-20'), years, terms })?.grade, 11);
});

test('20 Jan 2027: a Term 4 report filed as the final exam counts, a 2025 one does not', () => {
  assert.equal(reportPrompt({ currentGrade: 10, enrolments: g10, uploads: [{ term: 'Final Exam', academic_year: 2026 }], today: day('2027-01-20'), years, terms }), null);
  assert.equal(reportPrompt({ currentGrade: 10, enrolments: g10, uploads: [{ term: 'Term 4', academic_year: 2025 }], today: day('2027-01-20'), years, terms })?.term, 4);
});

test('1 Apr 2027 (after Term 1): no report prompt', () => {
  assert.equal(reportPrompt({ currentGrade: 10, enrolments: g10, uploads: [], today: day('2027-04-01'), years, terms }), null);
});

test('report prompt is for Grades 10 and 11 only', () => {
  assert.equal(reportPrompt({ currentGrade: 12, enrolments: [enrolled(2026, 12)], uploads: [], today: day('2026-12-03'), years, terms }), null);
});

test('"I don\'t have it yet" snoozes for 3 days, then the prompt is back', () => {
  const now = day('2026-12-03');
  const until = snoozeUntil(now);
  assert.equal(until.getTime() - now.getTime(), 3 * 86_400_000);
  const snoozes = [{ academic_year: 2026, term: 3, snoozed_until: until.toISOString() }];
  assert.equal(reportPrompt({ currentGrade: 10, enrolments: g10, uploads: [], snoozes, today: day('2026-12-05'), years, terms })?.snoozedUntil, until.toISOString());
  assert.equal(reportPrompt({ currentGrade: 10, enrolments: g10, uploads: [], snoozes, today: day('2026-12-06'), years, terms })?.snoozedUntil, null);
  // A Term 3 snooze does not hide the Term 4 prompt after closing day.
  assert.equal(reportPrompt({ currentGrade: 10, enrolments: g10, uploads: [], snoozes: [{ academic_year: 2026, term: 3, snoozed_until: '2026-12-12T00:00:00Z' }], today: day('2026-12-10'), years, terms })?.snoozedUntil, null);
});

test('a Term 4 report uploaded in January is filed under the year just ended', () => {
  assert.equal(reportAcademicYear('Term 4', day('2027-01-20'), years, terms), 2026);
  assert.equal(reportAcademicYear('Term 4', day('2026-12-20'), years, terms), 2026);
  assert.equal(reportAcademicYear('Term 1', day('2027-03-01'), years, terms), 2027);
  assert.equal(reportAcademicYear('Term 4', day('2027-12-01'), years, terms), 2027);
});

// --- Festive plan ----------------------------------------------------------------------------

test('promotion from report marks: 40% in a Home Language and two more, 30% in three more', () => {
  const pass = [
    { name: 'isiZulu Home Language', percentage: 55 }, { name: 'English First Additional Language', percentage: 48 },
    { name: 'Mathematical Literacy', percentage: 41 }, { name: 'Life Orientation', percentage: 70 },
    { name: 'Geography', percentage: 33 }, { name: 'History', percentage: 31 }, { name: 'Tourism', percentage: 22 },
  ];
  assert.equal(reportShowsPass(pass), true);
  assert.equal(reportShowsPass(pass.map((s) => (s.name.includes('Home') ? { ...s, percentage: 38 } : s))), false);
  assert.equal(reportShowsPass(pass.slice(0, 4)), null);
});

test('festive plan opens after year-end exams or in the year-end break, for Grades 10 and 11', () => {
  assert.equal(festiveBreak({ grade: 10, examsDone: true, today: day('2026-12-03'), holidays: SCHOOL_HOLIDAYS })?.id, '2026-year-end-break');
  assert.equal(festiveBreak({ grade: 11, examsDone: false, today: day('2026-12-20'), holidays: SCHOOL_HOLIDAYS })?.id, '2026-year-end-break');
  assert.equal(festiveBreak({ grade: 10, examsDone: false, today: day('2026-11-20'), holidays: SCHOOL_HOLIDAYS }), null);
  assert.equal(festiveBreak({ grade: 12, examsDone: true, today: day('2026-12-03'), holidays: SCHOOL_HOLIDAYS }), null);
  assert.equal(festiveBreak({ grade: 10, examsDone: false, today: day('2027-01-14'), holidays: SCHOOL_HOLIDAYS }), null);
});

test('study days skip 16, 25, 26 Dec and 1 Jan unless the learner opts in', () => {
  const holiday = SCHOOL_HOLIDAYS.find((h) => h.id === '2026-year-end-break');
  const days = holidayStudyDays({ holiday, today: day('2026-12-03'), publicHolidays: PUBLIC_HOLIDAYS });
  assert.equal(days[0], '2026-12-10');
  assert.equal(days.at(-1), '2027-01-12');
  for (const d of ['2026-12-16', '2026-12-25', '2026-12-26', '2027-01-01']) assert.ok(!days.includes(d), d);
  assert.equal(days.length, 34 - 4);
  const all = holidayStudyDays({ holiday, today: day('2026-12-03'), publicHolidays: PUBLIC_HOLIDAYS, includePublicHolidays: true });
  assert.equal(all.length, 34);
  assert.equal(holidayStudyDays({ holiday, today: day('2026-12-27'), publicHolidays: PUBLIC_HOLIDAYS })[0], '2026-12-27');
});

test('a Sunday holiday is skipped on its observed Monday too', () => {
  const holiday = SCHOOL_HOLIDAYS.find((h) => h.id === '2027-year-end-break');
  const days = holidayStudyDays({ holiday, today: day('2027-12-09'), publicHolidays: PUBLIC_HOLIDAYS });
  assert.ok(!days.includes('2027-12-26'));
  assert.ok(!days.includes('2027-12-27'));
});

test('sessions spread evenly from the first day, never on a skipped day', () => {
  const days = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'];
  assert.deepEqual(spreadSessions(['a', 'b', 'c'], days).map((s) => s.day), ['d1', 'd3', 'd5']);
  assert.deepEqual(spreadSessions(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], ['d1', 'd2']).map((s) => s.day), ['d1', 'd1', 'd1', 'd1', 'd2', 'd2', 'd2', 'd2']);
  assert.deepEqual(spreadSessions([], days), []);
});

test('plan sessions: report gaps first (weakest first), then preview topics interleaved by subject', () => {
  const sessions = festiveSessions(
    [{ subject: 'Mathematics', topics: [{ id: 'm1', name: 'Exponents' }, { id: 'm2', name: 'Equations' }] }, { subject: 'Tourism', topics: [] }, { subject: 'Geography', topics: [{ id: 'g1', name: 'Climatology' }] }],
    [{ subject: 'Accounting', percentage: 45, topics: [] }, { subject: 'Mathematics', percentage: 32, topics: [{ id: 'w1', name: 'Functions' }] }],
  );
  assert.deepEqual(sessions.map((s) => `${s.kind}:${s.subject}:${s.topic?.name ?? '-'}`), [
    'gap:Mathematics:Functions', 'gap:Accounting:-', 'preview:Mathematics:Exponents', 'preview:Geography:Climatology', 'preview:Mathematics:Equations',
  ]);
});

// --- Guards from the review against decision 0039 ------------------------------------------

const readSource = async (path) => (await import('node:fs/promises')).readFile(path, 'utf8');
const ENROLMENTS_MIGRATION = 'supabase/migrations/20261203130000_enrolments_and_report_prompts.sql';

/** The body of a function as the last migration that (re)defines it leaves it. */
async function latestDefinition(name) {
  const { readdir } = await import('node:fs/promises');
  const files = (await readdir('supabase/migrations')).filter((f) => f.endsWith('.sql')).sort();
  let body = '';
  for (const file of files) {
    const sql = await readSource(`supabase/migrations/${file}`);
    for (const m of sql.matchAll(new RegExp(`create or replace function public\\.${name}\\b[\\s\\S]*?\\n\\$\\$;`, 'g'))) body = m[0];
  }
  return body;
}

// Migrations already applied to production (2026-12-03 and 2026-12-04). Supabase never re-runs an applied file,
// so an edit here would silently never reach production: change behaviour in a new migration.
const APPLIED_MIGRATIONS = {
  '20260908213300_remote_baseline.sql': 'e288676ada3b05a9',
  '20260908213301_remote_storage_baseline.sql': '021eabb31df6dcd2',
  '20261109120000_harden_v2_security.sql': '20b813db01afe332',
  '20261109120100_fix_analysis_job_statuses.sql': '7725110120f45bad',
  '20261109120200_students_auth_user_unique.sql': 'bac0179054c156f6',
  '20261109120300_students_unlisted_school.sql': '2cadb40e983e0f88',
  '20261109120400_students_theme.sql': '62e644dd5b3c1cd1',
  '20261109120500_schools_district_no_default.sql': 'f76a1ed4754b19ec',
  '20261109120600_national_school_catalogue.sql': 'c7862d5c4bad229d',
  '20261109120700_assessment_calendar_rewrites_alerts.sql': '10b7763ee5ce33ee',
  '20261203120000_school_year_calendar.sql': '3aff5689871f7c8d',
  '20261203130000_enrolments_and_report_prompts.sql': '402ce25e6f5727c1',
  '20261203140000_school_calendar_2024_2025.sql': 'f32bf7684157dc1a',
  '20261203150000_confirm_enrolment_next_year.sql': '1e7f75d6c1421710',
  '20261203155000_enrolment_backfill_active_year.sql': '64e6d03b11f14702',
  '20261203160000_rollover_change_answer.sql': '2a4a134b82e9756a',
  '20261203170000_rollover_missed_years.sql': '6e37b58461529aab',
};

test('migrations already applied to production are never edited', async () => {
  const { createHash } = await import('node:crypto');
  for (const [file, hash] of Object.entries(APPLIED_MIGRATIONS)) {
    const sha = createHash('sha256').update(await readSource(`supabase/migrations/${file}`)).digest('hex').slice(0, 16);
    assert.equal(sha, hash, `${file} changed after it was applied; put the change in a new migration`);
  }
});

test('learners only read enrolments; writes go through confirm_enrolment and answer_rollover', async () => {
  const sql = await readSource(ENROLMENTS_MIGRATION);
  for (const table of ['enrolments', 'enrolment_subjects']) {
    const policies = [...sql.matchAll(new RegExp(`create policy "[^"]+" on public\\.${table} for (\\w+)`, 'g'))].map((m) => m[1]);
    assert.deepEqual(policies, ['select'], `${table} policies`);
  }
  assert.match(sql, /create or replace function public\.answer_rollover\([^)]*\)[\s\S]*?security definer/);
  for (const file of ['components/RolloverDialog.tsx', 'app/setup/page.tsx', 'app/profile/edit/page.tsx']) {
    assert.doesNotMatch(await readSource(file), /from\('enrolment(s|_subjects)'\)\.(insert|upsert|update|delete)/, file);
  }
});

test('the enrolment and report backfills read the calendar tables instead of fixed dates or years', async () => {
  const sql = await readSource(ENROLMENTS_MIGRATION);
  assert.doesNotMatch(sql, /'20\d\d-\d\d-\d\d'/);
  assert.doesNotMatch(sql, /\b20(26|27)\b/);
  assert.match(sql, /school_year_of\(/);
});

test('the closing-day Term 4 reminder is not written ahead of its date as a second alert', async () => {
  assert.doesNotMatch(await readSource('lib/report-prompt.ts'), /t4:reminder/);
});

test('confirm_enrolment accepts the current school year, next year only from setup or profile in Term 4, and at least MIN_SUBJECTS subjects', async () => {
  const body = await latestDefinition('confirm_enrolment');
  assert.match(body, /v_current integer := public\.school_year_of\(/);
  assert.match(body, /if p_year = v_current \+ 1 then[\s\S]*p_source not in \('setup', 'profile'\)[\s\S]*term = 4 and start_date <= v_today/);
  assert.match(body, /elsif p_year is distinct from v_current then/);
  assert.equal(Number(/array_length\(v_ids, 1\), 0\) < (\d+)/.exec(body)?.[1]), MIN_SUBJECTS);
  for (const file of ['components/RolloverDialog.tsx', 'app/setup/page.tsx', 'app/profile/edit/page.tsx']) {
    const src = await readSource(file);
    assert.match(src, /import \{[^}]*\bMIN_SUBJECTS\b[^}]*\} from '@\/lib\/school-progress'/, file);
    assert.doesNotMatch(src, /const MIN_SUBJECTS =|< 6\b|least 6\b/, file);
  }
});

test('rollover errors never show the database message', () => {
  const db = (message) => ({ message, code: '22023' });
  assert.equal(rolloverErrorMessage(db('Choose at least 6 subjects'), 'subjects', 11), `Choose at least ${MIN_SUBJECTS} subjects.`);
  assert.equal(rolloverErrorMessage(db('A subject is not offered in Grade 11'), 'subjects', 11), "One of these subjects isn't offered in Grade 11. Untick it and try again.");
  assert.match(rolloverErrorMessage(db('Only the current school year can be confirmed'), 'ask'), /^The school year changed/);
  assert.match(rolloverErrorMessage(db('Only the current or next school year can be confirmed'), 'subjects', 11), /^The school year changed/);
  assert.match(rolloverErrorMessage(db('This school year is already confirmed'), 'ask'), /already saved/);
  const leak = 'duplicate key value violates unique constraint "enrolments_pkey"';
  assert.equal(rolloverErrorMessage(db(leak), 'subjects', 11), 'We could not save your subjects. Try again.');
  assert.equal(rolloverErrorMessage({ message: 'TypeError: Failed to fetch' }, 'ask'), 'We could not save your answer. Try again.');
  assert.equal(rolloverErrorMessage(null, 'ask'), 'We could not save your answer. Try again.');
});

test('the rollover dialog does not render error.message', async () => {
  assert.doesNotMatch(await readSource('components/RolloverDialog.tsx'), /\.message\b/);
});

// --- Signing up for next year's grade (B1) ----------------------------------------------------

test('the school-year question is asked from Term 4 until the next year starts', () => {
  assert.equal(gradeYearChoice(day('2026-10-05')), null);
  const c = gradeYearChoice(day('2026-10-06'));
  assert.equal(c?.current.year, 2026);
  assert.equal(c?.next.year, 2027);
  assert.equal(gradeYearChoice(day('2026-12-20'))?.next.year, 2027);
  assert.equal(gradeYearChoice(day('2027-01-12'))?.next.year, 2027);
  assert.equal(gradeYearChoice(day('2027-01-13')), null);
  // No seeded year after 2027 yet: nothing to choose in Term 4 2027.
  assert.equal(gradeYearChoice(day('2027-11-01')), null);
});

test('a sign-up before the first seeded year belongs to that year', () => {
  // 2023 is the first seeded year (learners start 11 Jan 2023).
  assert.equal(signUpSchoolYear(day('2022-12-15'))?.year, 2023);
  assert.equal(signUpSchoolYear(day('2025-12-15'))?.year, 2025);
  assert.equal(signUpSchoolYear(day('2026-12-15'))?.year, 2026);
});

test('signed up in December for next year\'s Grade 11: no January rollover question', () => {
  const nextYearOnly = [enrolled(2027, 11)];
  assert.equal(rolloverPrompt({ enrolments: nextYearOnly, currentGrade: 11, joinedAt: '2026-12-15T10:00:00Z', today: day('2026-12-20'), years }), null);
  assert.equal(rolloverPrompt({ enrolments: nextYearOnly, currentGrade: 11, joinedAt: '2026-12-15T10:00:00Z', today: day('2027-01-13'), years }), null);
});

test('signed up for next year\'s Grade 11: asked for the Grade 10 report of the year ending', () => {
  const nextYearOnly = [enrolled(2027, 11)];
  const p = reportPrompt({ currentGrade: 11, enrolments: nextYearOnly, uploads: [], today: day('2026-12-15'), years, terms });
  assert.equal(p?.academicYear, 2026);
  assert.equal(p?.term, 4);
  assert.equal(p?.grade, 10);
  // In Term 4 before closing day: the Term 3 report, also as Grade 10.
  assert.equal(reportPrompt({ currentGrade: 11, enrolments: nextYearOnly, uploads: [], today: day('2026-11-02'), years, terms })?.grade, 10);
});

test('signed up for next year\'s Grade 10 (a Grade 9 now): no report is asked for', () => {
  assert.equal(reportPrompt({ currentGrade: 10, enrolments: [enrolled(2027, 10)], uploads: [], today: day('2026-12-15'), years, terms }), null);
});

test('the grade being finished this school year drives the festive plan', () => {
  assert.equal(gradeInSchoolYear([enrolled(2027, 11)], 2026, 11), null);
  assert.equal(gradeInSchoolYear([enrolled(2026, 10), enrolled(2027, 11)], 2026, 11), 10);
  assert.equal(gradeInSchoolYear([enrolled(2026, 11)], 2026, 11), 11);
  assert.equal(gradeInSchoolYear(null, 2026, 11), 11);
  assert.equal(gradeInSchoolYear([], 2026, 11), 11);
});

// --- Festive plan: a report below the pass rule, and the repeating switch (B6) ---------------

test('festiveReportResult: pass, below the rule, or unknown (no Term 4 report or too few marks)', async () => {
  const { festiveReportResult } = await import('../lib/school-progress.ts');
  const marks = (hl) => [['English Home Language', hl], ['isiZulu First Additional Language', 41], ['Mathematical Literacy', 40], ['Life Orientation', 55], ['History', 36], ['Geography', 33], ['Life Sciences', 31]].map(([name, percentage]) => ({ name, percentage }));
  assert.equal(festiveReportResult({ term: 'Term 4' }, marks(44)), 'pass');
  assert.equal(festiveReportResult({ term: 'Final Exam' }, marks(35)), 'below_pass');
  assert.equal(festiveReportResult({ term: 'Term 3' }, marks(35)), 'unknown');
  assert.equal(festiveReportResult(null, []), 'unknown');
  assert.equal(festiveReportResult({ term: 'Term 4' }, marks(35).slice(0, 5)), 'unknown');
});

test('festiveStanding: a report below the rule is not shown as "assumes you pass", and never as a fail', async () => {
  const { festiveStanding } = await import('../lib/school-progress.ts');
  const below = festiveStanding({ grade: 10, repeating: false, result: 'below_pass' });
  assert.match(below.message, /below the Grade 10 promotion rule/);
  assert.match(below.message, /not your official result/);
  assert.doesNotMatch(below.message, /assumes you pass|\bfail/i);
  assert.equal(below.action, "I'm repeating Grade 10");
  assert.equal(below.primary, true);
  assert.match(festiveStanding({ grade: 10, repeating: false, result: 'unknown' }).message, /assumes you pass to Grade 11/);
  assert.equal(festiveStanding({ grade: 10, repeating: false, result: 'pass' }), null);
});

test('festiveStanding: a learner on "repeating" can always switch back, even after a passing report', async () => {
  const { festiveStanding } = await import('../lib/school-progress.ts');
  for (const result of ['pass', 'below_pass', 'unknown']) {
    const s = festiveStanding({ grade: 11, repeating: true, result });
    assert.match(s.message, /repeating Grade 11/);
    assert.equal(s.action, 'Plan for Grade 12 instead');
  }
});

test('the home festive card follows the repeating switch', async () => {
  const card = await readSource('components/FestivePlan.tsx');
  assert.match(card, /repeating \? `Your Grade \$\{grade\} catch-up plan`/);
  assert.match(await readSource('app/page.tsx'), /repeating=\{festiveRepeating\}/);
});

test('a Grade 12 never sees "Year-end exams done": writers get the matric stage, late joiners did not write (B14)', async () => {
  const { calendarStatus, matricStage } = await import('../lib/school-calendar.ts');
  const today = new Date('2026-12-03T10:00:00+02:00');
  assert.equal(calendarStatus(12, today), null);
  assert.equal(matricStage(12, { today, joinedAt: '2026-11-30T08:00:00Z' }), null, 'joined after the last paper');
  assert.equal(matricStage(12, { today, joinedAt: '2026-08-17T08:00:00Z' })?.stage, 'results_pending', 'wrote it');
});

// --- Report alerts go read once they are out of date (B11) -----------------------------------

test('openReportAlertPrefix keeps only the report asked for now, and none while snoozed', async () => {
  const { openReportAlertPrefix, reportPromptState } = await import('../lib/school-progress.ts');
  const g11 = [enrolled(2026, 11)];
  const state = (iso, { uploads = [], snoozes = [] } = {}) => reportPromptState(
    { enrolments: { data: g11 }, jobs: { data: uploads }, snoozes: { data: snoozes } },
    { schema: 'ready', currentGrade: 11, today: day(iso), years, terms },
  );
  // Term 4 before closing day: the Term 3 alert stays.
  assert.equal(openReportAlertPrefix(state('2026-12-03')), 'report:2026:t3');
  // Closing day: Term 3 is no longer asked for, so its alert goes read; Term 4 stays.
  assert.equal(openReportAlertPrefix(state('2026-12-09')), 'report:2026:t4');
  // Snoozed: nothing stays unread (a new alert comes when the snooze ends).
  assert.equal(openReportAlertPrefix(state('2026-12-15', { snoozes: [{ academic_year: 2026, term: 4, snoozed_until: '2026-12-18T19:00:00' }] })), null);
  // Uploaded: nothing asked, so nothing stays.
  assert.equal(openReportAlertPrefix(state('2026-12-15', { uploads: [{ term: 'Term 4', academic_year: 2026 }] })), null);
  // After Term 1 of the next year the prompt ends; never-uploaded alerts go read (E5 in the scenarios).
  assert.equal(openReportAlertPrefix(state('2027-03-20')), null);
  // The prefix also covers the "after a snooze" alerts of the same report.
  assert.ok('report:2026:t4:after-2026-12-18'.startsWith(openReportAlertPrefix(state('2026-12-20'))));
});

test('alerts and snoozes close out-of-date report alerts; the old upload-only close is gone', async () => {
  const lib = await readSource('lib/report-prompt.ts');
  assert.match(lib, /export async function closeStaleReportAlerts/);
  assert.match(lib, /if \(!state\.enabled\) return;/);
  assert.match(lib, /\.not\('dedupe_key', 'like', `\$\{keep\}%`\)/);
  assert.doesNotMatch(lib, /closeUploadedReportAlerts/);
  assert.match(await readSource('app/api/alerts/route.ts'), /closeStaleReportAlerts\(supabase, learner\.studentId, report\)/);
  assert.match(await readSource('app/api/report-prompt/route.ts'), /closeStaleReportAlerts\(supabase, learner\.studentId, \{ enabled, prompt: snoozed/);
});

// --- Uploads without academic_year are filed like the backfill (B12) ------------------------

test('a job without academic_year counts under the same year the migration backfill gives it', () => {
  const g10 = [enrolled(2026, 10)];
  // A 2026 Term 4 report uploaded on 20 Jan 2027 (Term 1) before the migration: last year's report.
  const t4 = [{ term: 'Term 4', academic_year: null, created_at: '2027-01-20T08:00:00Z' }];
  assert.equal(reportPrompt({ currentGrade: 10, enrolments: g10, uploads: t4, today: day('2027-01-25'), years, terms }), null);
  // Labelled "Final Exam", uploaded on closing day: this year's.
  const fin = [{ term: 'Final Exam', academic_year: null, created_at: '2026-12-09T15:00:00Z' }];
  assert.equal(reportPrompt({ currentGrade: 10, enrolments: g10, uploads: fin, today: day('2026-12-10'), years, terms }), null);
});

test('before the first seeded year a January-March Term 4 report is last year\'s, as in the SQL backfill', () => {
  assert.equal(reportAcademicYear('Term 4', day('2022-02-10'), years, terms), 2021);
  assert.equal(reportAcademicYear('Final Exam', day('2022-03-31'), years, terms), 2021);
  assert.equal(reportAcademicYear('Term 4', day('2022-11-10'), years, terms), 2022);
  assert.equal(reportAcademicYear('Term 2', day('2022-02-10'), years, terms), 2022);
});

test('the migration backfills analysis_jobs.academic_year with the same rule', async () => {
  const sql = await readSource('supabase/migrations/20261203130000_enrolments_and_report_prompts.sql');
  assert.match(sql, /update public\.analysis_jobs j\s+set academic_year = case/);
  assert.match(sql, /when t1\.end_date is not null and d\.day <= t1\.end_date then y\.year - 1/);
  assert.match(sql, /extract\(month from d\.day\) <= 3 then 1/);
  assert.match(sql, /created_at at time zone 'Africa\/Johannesburg'/);
});

test('a profile save keeps a backfilled enrolment marked backfill', async () => {
  const body = await latestDefinition('confirm_enrolment');
  assert.match(body, /source = case when excluded\.source = 'profile' and enrolments\.source = 'backfill' then enrolments\.source else excluded\.source end/);
  assert.doesNotMatch(body, /confirmed_at = now\(\), source = excluded\.source/);
});

test('saving next year\'s grade in the profile never shows the database message', async () => {
  const db = (message) => ({ message, code: '22023' });
  assert.equal(gradeYearErrorMessage(db('Grade 12 does not follow from Grade 10'), 2027, 12), 'For 2027, choose Grade 10 or Grade 11.');
  assert.match(gradeYearErrorMessage(db('Next school year can only be chosen from Term 4'), 2027, 11), /can't choose your grade for 2027 yet/);
  assert.equal(gradeYearErrorMessage(db('Choose at least 6 subjects'), 2027, 11), `Choose at least ${MIN_SUBJECTS} subjects.`);
  assert.match(gradeYearErrorMessage(db('A subject is not offered in Grade 11'), 2027, 11), /isn't offered in Grade 11/);
  assert.equal(gradeYearErrorMessage(db('duplicate key value violates unique constraint "enrolments_pkey"'), 2027, 11), "We couldn't save your grade for 2027. Try again.");
  assert.equal(gradeYearErrorMessage(null, 2027), "We couldn't save your grade for 2027. Try again.");
  assert.doesNotMatch(await readSource('app/profile/edit/page.tsx'), /nextError\.message/);
});
