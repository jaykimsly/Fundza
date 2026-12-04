// Catalogue 6.1: calendar facts and labels (decision 0039: calendar data). TC-001 … TC-031.
import { tc, expect, given } from './tc.mjs';
import { timeline, row } from '../simulate.mjs';
import { Learner } from '../harness/learner.mjs';
import { setNow } from '../harness/clock.mjs';
import { dbAvailable, psql } from '../db/local-db.mjs';
import {
  ACADEMIC_YEARS, PUBLIC_HOLIDAYS, SCHOOL_HOLIDAYS, TERMS, YEAR_END_WINDOWS, calendarFacts, calendarStatus, curriculumTerms, currentTerm,
  formatDay, formatRange, formatShortDay, gradeTermPhase, holidayOn, isSchoolDay, schoolYear, yearEndExamsDone,
} from '../../../lib/school-calendar.ts';

const day = (iso, time = '09:00') => new Date(`${iso}T${time}:00`);
const addDays = (iso, n) => { const d = day(iso); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const P1 = await timeline('P1');
const P2 = await timeline('P2');
const E8 = await timeline('E8');

tc('TC-001', { persona: 'all', title: 'learners_start = Term 1 start and learners_end = Term 4 end for every year', where: 'lib/school-calendar.ts:ACADEMIC_YEARS' }, () => {
  for (const y of ACADEMIC_YEARS) {
    expect(y.learners_start, TERMS.find((t) => t.year === y.year && t.term === 1).start, `${y.year} learners_start`);
    expect(y.learners_end, TERMS.find((t) => t.year === y.year && t.term === 4).end, `${y.year} learners_end`);
  }
});

tc('TC-002', { persona: 'all', title: 'the mirrors equal the migration seed rows (local Postgres, all migrations applied)', where: 'lib/school-calendar.ts mirrors', skip: dbAvailable ? undefined : 'no local Postgres (run tests/journey/db/setup.sh)' }, () => {
  const rows = (sql) => psql(sql).split('\n').filter(Boolean);
  expect(rows("select year||' '||term||' '||start_date||' '||end_date from school_terms order by year, term"), TERMS.map((t) => `${t.year} ${t.term} ${t.start} ${t.end}`), 'school_terms');
  expect(rows("select year||' '||learners_start||' '||learners_end||' '||educators_start||' '||educators_end||' '||verified from academic_years order by year"), ACADEMIC_YEARS.map((y) => `${y.year} ${y.learners_start} ${y.learners_end} ${y.educators_start} ${y.educators_end} ${y.verified}`), 'academic_years');
  expect(rows("select id||' '||start_date||' '||end_date||' '||kind||' '||verified from school_holidays order by id"), [...SCHOOL_HOLIDAYS].sort((a, b) => (a.id < b.id ? -1 : 1)).map((h) => `${h.id} ${h.start_date} ${h.end_date} ${h.kind} ${h.verified}`), 'school_holidays');
  expect(rows("select date||' '||observed_date||' '||name from public_holidays order by date"), [...PUBLIC_HOLIDAYS].sort((a, b) => a.date.localeCompare(b.date)).map((h) => `${h.date} ${h.observed_date} ${h.name}`), 'public_holidays');
  expect(rows("select id||' '||start_date||' '||end_date||' '||verified from assessment_windows where kind in ('year_end','nsc_final') order by id"), [...YEAR_END_WINDOWS].sort((a, b) => (a.id < b.id ? -1 : 1)).map((w) => `${w.id} ${w.start_date} ${w.end_date} ${w.verified}`), 'year-end windows');
});

tc('TC-003', { persona: 'all', title: 'each term break runs from the day after a term to the day before the next; 2025 year-end ends 13 Jan 2026', where: 'lib/school-calendar.ts:SCHOOL_HOLIDAYS' }, () => {
  const terms = [...TERMS].sort((a, b) => a.start.localeCompare(b.start));
  for (const h of SCHOOL_HOLIDAYS.filter((x) => x.kind === 'term_break')) {
    const before = terms.find((t) => addDays(t.end, 1) === h.start_date);
    expect(!!before, true, `${h.id} starts the day after a term ends`);
    const after = terms.find((t) => t.start > h.end_date);
    if (after) expect(addDays(h.end_date, 1), after.start, `${h.id} ends the day before the next term`);
  }
  expect(SCHOOL_HOLIDAYS.find((h) => h.id === '2025-year-end-break')?.end_date, '2026-01-13', '2025 year-end break end');
});

tc('TC-004', { persona: 'E8', date: '2026-08-09/10', title: "Women's Day on a Sunday is observed on Monday, labelled \"(observed)\"", where: 'lib/school-calendar.ts:holidayOn, calendarStatus' }, () => {
  const sun = holidayOn(day('2026-08-09'));
  expect([sun?.kind, sun?.name, sun?.observed], ['public', "National Women's Day", false], '9 Aug');
  expect(holidayOn(day('2026-08-10'))?.observed, true, '10 Aug observed');
  expect(row(E8, '2026-08-10').appBar, "National Women's Day (observed) · public holiday", 'app bar 10 Aug');
});

tc('TC-005', { persona: 'P1', date: '2026-03-21', title: 'a Saturday holiday does not move', where: 'lib/school-calendar.ts:PUBLIC_HOLIDAYS' }, () => {
  expect(calendarStatus(11, day('2026-03-21'))?.label, 'Human Rights Day · public holiday', '21 Mar');
  expect(holidayOn(day('2026-03-23')), null, '23 Mar');
});

tc('TC-006', { persona: 'P1', date: '2024-06-17, 2025-04-28', title: '2024/2025 Sunday holidays are observed on Monday', where: 'lib/school-calendar.ts:PUBLIC_HOLIDAYS' }, () => {
  expect(PUBLIC_HOLIDAYS.find((h) => h.date === '2024-06-16')?.observed_date, '2024-06-17', 'Youth Day 2024');
  expect(PUBLIC_HOLIDAYS.find((h) => h.date === '2025-04-27')?.observed_date, '2025-04-28', 'Freedom Day 2025');
  expect(row(P1, '2024-06-17').appBar, 'Youth Day (observed) · public holiday', 'P1-23 app bar');
  expect(row(P1, '2025-04-28').appBar, 'Freedom Day (observed) · public holiday', 'P1-49 app bar');
});

tc('TC-007', { persona: 'P1', date: '2024-05-29, 2026-11-04', title: 'declared election days are public holidays', where: 'lib/school-calendar.ts:PUBLIC_HOLIDAYS' }, () => {
  expect(row(P1, '2024-05-29').appBar, 'National and provincial elections · public holiday', 'P1-19');
  expect(row(P2, '2026-11-04').appBar, 'Local government elections · public holiday', 'P1-93 (Grade 11 view)');
});

tc('TC-008', { persona: 'P1', date: '2026-06-15', title: 'special school holiday line', where: 'lib/school-calendar.ts:holidayOn, rawCalendarStatus' }, () => {
  expect(holidayOn(day('2026-06-15'))?.kind, 'special', 'kind');
  expect(row(P1, '2026-06-15').homeLine, 'Special school holiday · no school today. Here\'s your mission for today.', 'P1-80 home line');
});

tc('TC-009', { persona: 'P1', date: '2026-04-03', title: 'a public holiday wins over the term break', where: 'lib/school-calendar.ts:holidayOn' }, () => {
  expect(row(P1, '2026-04-03').appBar, 'Good Friday · public holiday', 'P1-74');
});

tc('TC-010', { persona: 'P1', date: '2026-09-24/25', title: 'Heritage Day on the first break day, then the break label', where: 'lib/school-calendar.ts:termAfter' }, () => {
  expect(row(P1, '2026-09-24').appBar, 'Heritage Day · public holiday', 'P1-89');
  expect(row(P1, '2026-09-25').appBar, 'School holidays · Term 4 starts 6 Oct', '25 Sep');
});

tc('TC-011', { persona: 'P2', title: 'first break day: app bar and home line name the break and the next term', where: 'lib/school-calendar.ts:rawCalendarStatus' }, () => {
  let checked = 0;
  for (const h of SCHOOL_HOLIDAYS.filter((x) => x.kind === 'term_break')) {
    const r = row(P2, h.start_date);
    if (!r?.account || holidayOn(day(h.start_date))?.kind === 'public' || r.matricStage) continue;
    const next = addDays(h.end_date, 1);
    const term = TERMS.find((t) => t.start === next)?.term ?? 1;
    expect(r.appBar, `School holidays · Term ${term} starts ${formatShortDay(next)}`, `${h.start_date} app bar`);
    expect(r.homeLine, `${h.name} until ${formatDay(h.end_date)} · Term ${term} starts ${formatDay(next)}. Here's your mission for today.`, `${h.start_date} home line`);
    checked++;
  }
  given(checked >= 8, `checked ${checked} breaks`);
});

tc('TC-012', { persona: 'P2', date: '2026-12-10', title: 'the year-end break names Term 1', where: 'lib/school-calendar.ts:termAfter' }, () => {
  expect(row(P2, '2026-12-10').appBar, 'School holidays · Term 1 starts 13 Jan', 'P2-98');
});

tc('TC-013', { persona: 'P1', title: 'first and last day of every term: week 1, and week = weeks', where: 'lib/school-calendar.ts:currentTerm' }, () => {
  for (const t of TERMS) {
    expect(currentTerm(day(t.start))?.week, 1, `${t.year} T${t.term} first day`);
    const last = currentTerm(day(t.end));
    expect(last?.week, last?.weeks, `${t.year} T${t.term} last day`);
  }
  expect([currentTerm(day('2026-03-27')).week, currentTerm(day('2026-03-27')).weeks], [11, 11], '27 Mar 2026');
  expect([currentTerm(day('2026-12-09')).week, currentTerm(day('2026-12-09')).weeks], [10, 10], '9 Dec 2026');
});

tc('TC-014', { persona: 'P1, P2', title: 'outside a term the label names the right year\'s next term', where: 'components/AppShell.tsx:termLabel' }, () => {
  for (const r of [...P1.rows, ...P2.rows].filter((x) => x.account)) {
    const m = /Term (\d) starts (\d+ \w+)/.exec(r.appBar);
    if (!m) continue;
    const next = TERMS.find((t) => t.start > r.date);
    expect(`Term ${m[1]} starts ${m[2]}`, `Term ${next.term} starts ${formatShortDay(next.start)}`, `${r.date} "${r.appBar}"`);
  }
  const l = new Learner('TC014');
  setNow('2022-12-20T20:00');
  expect(l.appBar({ grade: 10, joinedAt: '2022-12-01' }).termLabel, 'Holidays · Term 1 starts 11 Jan', 'before the first seeded year');
});

tc('TC-015', { persona: 'all', date: '2028-01-20', title: 'after the last seeded term with no break row: "Keep your streak going"', where: 'components/AppShell.tsx:termLabel' }, () => {
  setNow('2028-01-20T20:00');
  expect(new Learner('TC015').appBar({ grade: 11, joinedAt: '2026-01-01' }).termLabel, 'Keep your streak going', 'label');
});

tc('TC-016', { persona: 'P1', date: '2026-01-13', title: 'last day of the 2025 break uses the named break', where: 'lib/school-calendar.ts:SCHOOL_HOLIDAYS' }, () => {
  expect(row(P2, '2026-01-13').appBar, 'School holidays · Term 1 starts 14 Jan', 'P1-69 (Grade 10/11 view)');
});

tc('TC-017', { persona: 'all', date: '2023-12-05', title: 'unverified rows are marked "(provisional)"', where: 'lib/school-calendar.ts:calendarStatus' }, () => {
  const s = calendarStatus(10, day('2023-12-05'));
  expect([s?.label.endsWith(' (provisional)'), s?.sentence.endsWith(' (provisional)')], [true, true], `2023 (unverified year): "${s?.label}"`);
});

tc('TC-018', { persona: 'P2', date: '2026-11-28', bug: 'B10', title: 'exams-done label is provisional while the Grade 10-11 window is unverified', where: 'lib/school-calendar.ts:rawCalendarStatus' }, () => {
  given(YEAR_END_WINDOWS.find((w) => w.id === 'year-end-2026').verified === false, 'window unverified');
  expect(row(P2, '2026-11-28').appBar, 'Year-end exams done · school closes 9 Dec (provisional)', 'P2-95 app bar');
});

tc('TC-019', { persona: 'P2', date: '2026-11-27/28', title: 'exams-done starts the day after the window', where: 'lib/school-calendar.ts:yearEndExamsDone' }, () => {
  expect(row(P2, '2026-11-27').appBar, 'Term 4 · Week 8 of 10', 'P2-94');
  expect([yearEndExamsDone(11, day('2026-11-27')), yearEndExamsDone(11, day('2026-11-28'))], [false, true], 'yearEndExamsDone');
});

tc('TC-020', { persona: 'P1', date: '2026-11-27', title: 'Grade 12: exams done, but the matric stage is shown first', where: 'components/AppShell.tsx:termLabel' }, () => {
  expect(yearEndExamsDone(12, day('2026-11-27')), true, 'yearEndExamsDone(12)');
  expect(row(P1, '2026-11-27').appBar, 'NSC done · results in 46 days', 'P1-95');
});

tc('TC-021', { persona: 'all', title: 'yearEndExamsDone guards', where: 'lib/school-calendar.ts:yearEndExamsDone' }, () => {
  expect(yearEndExamsDone(null, day('2026-12-01')), false, 'null grade');
  expect(yearEndExamsDone(11, day('2022-12-01')), false, 'before any school year');
});

tc('TC-022', { persona: 'all', title: 'windows from /api/exam-dates override the mirror', where: 'lib/school-calendar.ts:yearEndExamsDone' }, () => {
  expect(yearEndExamsDone(11, day('2026-11-28'), [{ kind: 'year_end', grades: [10, 11], end_date: '2026-12-04' }]), false, 'later window');
});

tc('TC-023', { persona: 'P1', title: '1-13 Jan 2026 belongs to 2025; 14 Jan is 2026', where: 'lib/school-calendar.ts:schoolYear' }, () => {
  for (let d = 1; d <= 13; d++) expect(schoolYear(day(`2026-01-${String(d).padStart(2, '0')}`))?.year, 2025, `2026-01-${d}`);
  expect(schoolYear(day('2026-01-14'))?.year, 2026, '14 Jan');
});

tc('TC-024', { persona: 'all', title: 'isSchoolDay', where: 'lib/school-calendar.ts:isSchoolDay' }, () => {
  const cases = { '2026-11-07': false, '2026-04-27': false, '2026-08-10': false, '2026-06-15': false, '2026-07-01': false, '2026-12-10': false, '2022-06-01': false, '2027-01-13': true, '2026-11-05': true };
  for (const [d, v] of Object.entries(cases)) expect(isSchoolDay(day(d)), v, d);
});

tc('TC-025', { persona: 'all', date: '2026-12-03', title: 'calendarFacts on 3 Dec 2026 and during a break', where: 'lib/school-calendar.ts:calendarFacts' }, () => {
  const f = calendarFacts(day('2026-12-03'));
  expect([f.academicYear?.year, f.schoolBreak?.id, f.schoolBreak?.status, f.publicHolidays[0]?.date], [2026, '2026-year-end-break', 'next', '2026-12-16'], 'facts');
  expect(calendarFacts(day('2026-12-20')).schoolBreak?.status, 'current', 'in the break');
});

tc('TC-026', { persona: 'all', title: '/api/exam-dates returns term, academicYear, schoolBreak, publicHolidays', where: 'app/api/exam-dates/route.ts:GET' }, async () => {
  const l = new Learner('TC026');
  await l.signUp('2026-11-20T10:00', { grade: 12, subjects: ['English Home Language', 'isiZulu First Additional Language', 'Life Orientation', 'Mathematics', 'Physical Sciences', 'Geography'] });
  l.at('2026-12-09T20:00');
  const d = await l.examDates();
  expect([d.term?.week <= d.term?.weeks, d.academicYear?.year, !!d.schoolBreak, Array.isArray(d.publicHolidays)], [true, 2026, true, true], 'fields');
});

tc('TC-027', { persona: 'all', title: 'gradeTermPhase labels', where: 'lib/school-calendar.ts:gradeTermPhase' }, () => {
  expect([1, 2, 3, 4].map((t) => gradeTermPhase(12, t).label), ['Teaching term', 'Teaching term', 'Last teaching term · trial exams', 'NSC final exams'], 'Grade 12');
  expect([1, 2, 3, 4].map((t) => gradeTermPhase(11, t).label), ['Teaching term', 'Teaching term', 'Teaching term', 'Revision and year-end exams'], 'Grade 11');
});

tc('TC-028', { persona: 'all', title: 'curriculumTerms', where: 'lib/school-calendar.ts:curriculumTerms' }, () => {
  expect([curriculumTerms(12), curriculumTerms(10)], [[1, 2, 3], [1, 2, 3, 4]], 'terms');
});

tc('TC-029', { persona: 'all', title: 'formatShortDay / formatRange', where: 'lib/school-calendar.ts:formatShortDay' }, () => {
  expect([formatShortDay('2026-12-09'), formatShortDay('2026-12-09', { weekday: true }), formatRange('2026-12-10', '2027-01-12')], ['9 Dec', 'Wed, 9 Dec', '10 Dec – 12 Jan 2027'], 'formats');
});

tc('TC-030', { persona: 'E10', date: '2026-12-07, 2027-01-13', title: 'an independent school still follows the public calendar (0039)', where: 'lib/school-progress.ts:reportPrompt, rolloverPrompt' }, async () => {
  const E10 = await timeline('E10');
  expect(row(E10, '2026-12-07').reportPrompt, 'Term 3 now (2026, Gr 11); Term 4 reminder on 2026-12-09', 'E10-03');
  expect(row(E10, '2027-01-13').actions.some((a) => a.startsWith('rollover shown: Did you pass to Grade 12?')), true, 'E10-06 rollover on 13 Jan');
});

tc('TC-031', { persona: 'E8', date: '2026-08-09 23:55 → 00:05', title: 'AppShell recomputes the label after midnight', where: 'components/AppShell.tsx:termLabel' }, () => {
  const l = new Learner('TC031');
  setNow('2026-08-09T23:55');
  const before = l.appBar({ grade: 11, joinedAt: '2026-08-01' }).termLabel;
  setNow('2026-08-10T00:05');
  const after = l.appBar({ grade: 11, joinedAt: '2026-08-01' }).termLabel;
  expect([before, after], ["National Women's Day · public holiday", "National Women's Day (observed) · public holiday"], 'labels');
});
