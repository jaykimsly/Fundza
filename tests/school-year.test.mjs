import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  ACADEMIC_YEARS, SCHOOL_HOLIDAYS, PUBLIC_HOLIDAYS, YEAR_END_WINDOWS, TERMS,
  schoolYear, holidayOn, currentBreak, nextBreak, isSchoolDay, yearEndExamsDone, calendarStatus, calendarFacts, formatShortDay, formatRange,
} from '../lib/school-calendar.ts';

const day = (iso) => new Date(`${iso}T09:00:00`);

// --- Mirrors match the migration seed rows -------------------------------------------------

const migrationsDir = new URL('../supabase/migrations/', import.meta.url);
const sql = readdirSync(migrationsDir).sort().map((f) => readFileSync(new URL(f, migrationsDir), 'utf8')).join('\n');

/** Parse one SQL value tuple: quoted strings ('' escapes), numbers, booleans, null. */
function parseTuple(body) {
  const values = [];
  let i = 0;
  while (i < body.length) {
    const c = body[i];
    if (c === ' ' || c === ',') { i++; continue; }
    if (c === "'") {
      let s = '';
      i++;
      while (i < body.length) {
        if (body[i] === "'" && body[i + 1] === "'") { s += "'"; i += 2; continue; }
        if (body[i] === "'") { i++; break; }
        s += body[i++];
      }
      values.push(s);
      continue;
    }
    const m = /^[^,\s]+/.exec(body.slice(i));
    const tok = m[0];
    values.push(tok === 'true' ? true : tok === 'false' ? false : tok === 'null' ? null : Number(tok));
    i += tok.length;
  }
  return values;
}

/** Every row seeded into a table across all migrations (later rows win on the same key). */
function seedRows(table) {
  const rows = [];
  const re = new RegExp(`insert into public\\.${table} \\(([^)]+)\\) values\\n([\\s\\S]*?)\\non conflict`, 'g');
  for (const [, cols, block] of sql.matchAll(re)) {
    const names = cols.split(',').map((c) => c.trim());
    for (const line of block.split('\n')) {
      const m = /^\s*\((.*)\),?$/.exec(line);
      if (!m) continue;
      const vals = parseTuple(m[1]);
      rows.push(Object.fromEntries(names.map((n, k) => [n, vals[k]])));
    }
  }
  return rows;
}

const pick = (row, keys) => Object.fromEntries(keys.map((k) => [k, row[k]]));
const byKey = (rows, key) => [...new Map(rows.map((r) => [r[key], r])).values()].sort((a, b) => String(a[key]).localeCompare(String(b[key])));

test('ACADEMIC_YEARS matches the academic_years seed', () => {
  const keys = ['year', 'learners_start', 'learners_end', 'educators_start', 'educators_end', 'verified'];
  assert.deepEqual(byKey(seedRows('academic_years'), 'year').map((r) => pick(r, keys)), byKey(ACADEMIC_YEARS, 'year').map((r) => pick(r, keys)));
});

test('SCHOOL_HOLIDAYS matches the school_holidays seed', () => {
  const keys = ['id', 'year', 'name', 'start_date', 'end_date', 'kind', 'verified'];
  assert.deepEqual(byKey(seedRows('school_holidays'), 'id').map((r) => pick(r, keys)), byKey(SCHOOL_HOLIDAYS, 'id').map((r) => pick(r, keys)));
});

test('PUBLIC_HOLIDAYS matches the public_holidays seed', () => {
  const keys = ['date', 'name', 'observed_date', 'verified'];
  assert.deepEqual(byKey(seedRows('public_holidays'), 'date').map((r) => pick(r, keys)), byKey(PUBLIC_HOLIDAYS, 'date').map((r) => pick(r, keys)));
});

test('YEAR_END_WINDOWS matches the year_end and nsc_final assessment_windows seed', () => {
  const seeded = byKey(seedRows('assessment_windows').filter((r) => r.kind === 'year_end' || r.kind === 'nsc_final'), 'id')
    .map((r) => ({ id: r.id, kind: r.kind, grades: r.grades.replace(/[{}]/g, '').split(',').map(Number), start_date: r.start_date, end_date: r.end_date, verified: r.verified }));
  assert.deepEqual(seeded, byKey(YEAR_END_WINDOWS, 'id'));
});

test('TERMS matches the school_terms seed', () => {
  const seeded = seedRows('school_terms').map((r) => ({ year: r.year, term: r.term, start: r.start_date, end: r.end_date }));
  const latest = [...new Map(seeded.map((r) => [`${r.year}-${r.term}`, r])).values()].sort((a, b) => a.start.localeCompare(b.start));
  assert.deepEqual(latest, [...TERMS].sort((a, b) => a.start.localeCompare(b.start)));
});

test('learner dates match Term 1 start and Term 4 end; breaks fill the gaps between terms', () => {
  for (const y of ACADEMIC_YEARS) {
    assert.equal(TERMS.find((t) => t.year === y.year && t.term === 1)?.start, y.learners_start);
    assert.equal(TERMS.find((t) => t.year === y.year && t.term === 4)?.end, y.learners_end);
  }
  assert.equal(schoolYear(day('2026-12-03'))?.learners_end, '2026-12-09');
});

test('observed_date is the Monday after a Sunday holiday, otherwise the date itself', () => {
  for (const h of PUBLIC_HOLIDAYS) {
    const sunday = new Date(`${h.date}T00:00:00`).getDay() === 0;
    const expected = new Date(`${h.date}T00:00:00`);
    if (sunday) expected.setDate(expected.getDate() + 1);
    const iso = `${expected.getFullYear()}-${String(expected.getMonth() + 1).padStart(2, '0')}-${String(expected.getDate()).padStart(2, '0')}`;
    assert.equal(h.observed_date, iso, h.name + ' ' + h.date);
  }
});

// --- schoolYear ----------------------------------------------------------------------------

test('schoolYear: the year that has started for learners; year-end holidays belong to the year just ended', () => {
  assert.equal(schoolYear(day('2026-12-03'))?.year, 2026);
  assert.equal(schoolYear(day('2026-12-31'))?.year, 2026);
  assert.equal(schoolYear(day('2027-01-12'))?.year, 2026);
  assert.equal(schoolYear(day('2027-01-13'))?.year, 2027);
  assert.equal(schoolYear(day('2025-12-31')), null);
});

// --- holidayOn -----------------------------------------------------------------------------

test('holidayOn: public holidays, Sunday holidays and their observed Monday', () => {
  assert.deepEqual(holidayOn(day('2027-03-22')), { kind: 'public', name: 'Human Rights Day', date: '2027-03-21', observed: true, verified: true });
  assert.equal(holidayOn(day('2027-03-21'))?.observed, false);
  assert.equal(holidayOn(day('2026-08-10'))?.name, "National Women's Day");
  assert.equal(holidayOn(day('2027-12-27'))?.name, 'Day of Goodwill');
  assert.equal(holidayOn(day('2026-11-04'))?.name, 'Local government elections');
});

test('holidayOn: a Saturday holiday does not move to Monday', () => {
  assert.equal(holidayOn(day('2027-05-01'))?.name, "Workers' Day");
  assert.equal(holidayOn(day('2027-05-03')), null);
});

test('holidayOn: special school holiday, term break, and an ordinary school day', () => {
  assert.equal(holidayOn(day('2027-04-26'))?.kind, 'special');
  assert.equal(holidayOn(day('2026-06-15'))?.kind, 'special');
  assert.equal(holidayOn(day('2026-12-10'))?.kind, 'term_break');
  assert.equal(holidayOn(day('2026-12-16'))?.kind, 'public');
  assert.equal(holidayOn(day('2026-12-03')), null);
});

// --- currentBreak / nextBreak --------------------------------------------------------------

test('currentBreak and nextBreak around the 2026/27 year end', () => {
  assert.equal(currentBreak(day('2026-12-03')), null);
  assert.equal(nextBreak(day('2026-12-03'))?.id, '2026-year-end-break');
  assert.equal(currentBreak(day('2026-12-10'))?.id, '2026-year-end-break');
  assert.equal(currentBreak(day('2027-01-12'))?.id, '2026-year-end-break');
  assert.equal(currentBreak(day('2027-01-13')), null);
  assert.equal(nextBreak(day('2027-01-13'))?.id, '2027-term1-break');
  assert.equal(currentBreak(day('2027-04-26')), null, 'a special school holiday is not a term break');
});

// --- isSchoolDay ---------------------------------------------------------------------------

test('isSchoolDay', () => {
  assert.equal(isSchoolDay(day('2026-12-03')), true);
  assert.equal(isSchoolDay(day('2026-12-05')), false, 'Saturday');
  assert.equal(isSchoolDay(day('2026-12-09')), true, 'last day for learners');
  assert.equal(isSchoolDay(day('2026-12-10')), false, 'school holidays');
  assert.equal(isSchoolDay(day('2027-01-12')), false, 'educators only');
  assert.equal(isSchoolDay(day('2027-01-13')), true, 'first day of 2027');
  assert.equal(isSchoolDay(day('2027-03-22')), false, 'observed Human Rights Day');
  assert.equal(isSchoolDay(day('2027-04-26')), false, 'special school holiday');
  assert.equal(isSchoolDay(day('2026-11-04')), false, 'election day');
  assert.equal(isSchoolDay(day('2025-12-01')), false, 'before seeded years');
});

// --- yearEndExamsDone ----------------------------------------------------------------------

test('yearEndExamsDone: Grades 10-11 after the year_end window, through the holidays', () => {
  assert.equal(yearEndExamsDone(11, day('2026-11-27')), false, 'last exam day');
  assert.equal(yearEndExamsDone(11, day('2026-11-28')), true);
  assert.equal(yearEndExamsDone(10, day('2026-12-03')), true);
  assert.equal(yearEndExamsDone(10, day('2027-01-12')), true);
  assert.equal(yearEndExamsDone(10, day('2027-01-13')), false, 'new school year');
  assert.equal(yearEndExamsDone(null, day('2026-12-03')), false);
});

test('yearEndExamsDone: Grade 12 uses the NSC window; windows can be passed in', () => {
  assert.equal(yearEndExamsDone(12, day('2026-11-26')), false);
  assert.equal(yearEndExamsDone(12, day('2026-11-27')), true);
  const windows = [{ kind: 'year_end', grades: [10, 11], end_date: '2026-12-04' }];
  assert.equal(yearEndExamsDone(11, day('2026-12-03'), windows), false);
  assert.equal(yearEndExamsDone(11, day('2026-12-07'), windows), true);
});

// --- calendarStatus (labels) ---------------------------------------------------------------

test('3 Dec 2026: Grade 10/11 after year-end exams sees "Year-end exams done", not a teaching week', () => {
  for (const grade of [10, 11]) {
    const s = calendarStatus(grade, day('2026-12-03'));
    assert.equal(s?.kind, 'exams_done');
    assert.match(s.label, /^Year-end exams done · school closes 9 Dec\b/);
    assert.doesNotMatch(s.label, /Week/);
  }
  assert.equal(calendarStatus(11, day('2026-11-20')), null, 'still writing: normal term label');
});

test('10 Dec 2026: school holidays, Term 1 starts 13 Jan', () => {
  const s = calendarStatus(11, day('2026-12-10'));
  assert.equal(s?.kind, 'school_holidays');
  assert.match(s.label, /^School holidays · Term 1 starts 13 Jan/);
  assert.match(s.sentence, /^Year-end school holidays until 12 January · Term 1 starts 13 January/);
});

test('a mid-year break names the term that follows', () => {
  assert.match(calendarStatus(10, day('2027-07-01')).label, /^School holidays · Term 3 starts 20 Jul/);
  assert.match(calendarStatus(10, day('2027-12-20')).label, /^School holidays · Term 1 starts 12 Jan/);
});

test('22 Mar 2027: observed Human Rights Day shows its name', () => {
  const s = calendarStatus(10, day('2027-03-22'));
  assert.equal(s?.kind, 'public_holiday');
  assert.equal(s.label, 'Human Rights Day (observed) · public holiday');
});

test('public holiday inside the year-end break shows its name; special school holiday shows its name', () => {
  assert.equal(calendarStatus(11, day('2026-12-16'))?.label, 'Day of Reconciliation · public holiday');
  assert.equal(calendarStatus(11, day('2027-04-26'))?.label, 'Special school holiday');
});

test('year boundary: 12 Jan 2027 is still holidays, 13 Jan 2027 is a normal teaching day', () => {
  assert.equal(calendarStatus(11, day('2027-01-12'))?.kind, 'school_holidays');
  assert.equal(calendarStatus(11, day('2027-01-13')), null);
  assert.equal(calendarStatus(11, day('2026-12-09'))?.kind, 'exams_done', 'closing day');
});

test('unverified calendar data is labelled provisional', async () => {
  const { calendarStatus: status, PUBLIC_HOLIDAYS: holidays } = await import('../lib/school-calendar.ts');
  const row = holidays.find((h) => h.date === '2027-08-09');
  row.verified = false;
  try {
    assert.equal(status(10, day('2027-08-09'))?.label, "National Women's Day · public holiday (provisional)");
  } finally {
    row.verified = true;
  }
});

// --- calendarFacts (/api/exam-dates) -------------------------------------------------------

test('calendarFacts on 3 Dec 2026: 2026 year, next break is the year end, holidays from 16 Dec', () => {
  const f = calendarFacts(day('2026-12-03'));
  assert.deepEqual(
    pick(f.academicYear, ['year', 'learners_start', 'learners_end', 'educators_start', 'educators_end']),
    { year: 2026, learners_start: '2026-01-14', learners_end: '2026-12-09', educators_start: '2026-01-12', educators_end: '2026-12-11' },
  );
  assert.equal(f.schoolBreak?.id, '2026-year-end-break');
  assert.equal(f.schoolBreak?.status, 'next');
  assert.deepEqual(f.publicHolidays.slice(0, 3).map((h) => h.observed_date), ['2026-12-16', '2026-12-25', '2026-12-26']);
  assert.ok(f.publicHolidays.every((h) => h.observed_date >= '2026-12-03' && h.observed_date < '2027-12-04'));
});

test('calendarFacts during the holidays: the current break; observed dates count as upcoming', () => {
  const f = calendarFacts(day('2026-12-20'));
  assert.equal(f.schoolBreak?.status, 'current');
  assert.equal(f.academicYear?.year, 2026);
  assert.ok(calendarFacts(day('2027-03-22')).publicHolidays.some((h) => h.date === '2027-03-21'));
});

test('short dates have no leading zero', () => {
  assert.equal(formatShortDay('2026-12-09'), '9 Dec');
  assert.equal(formatShortDay('2026-12-09', { weekday: true }), 'Wed, 9 Dec');
  assert.equal(formatRange('2026-11-02', '2026-11-27'), '2 Nov – 27 Nov 2026');
});
