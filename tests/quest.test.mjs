import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { API_MAX_ROWS, collectPages, dayKey, monthGrid, monthPractice, practiceDaysLastWeek, practiceDaysThisWeek, weekStart, levelFromXp, practiceDays, xpFromAttempts } from '../lib/quest.ts';

/** A fake paged table: rows 0..n-1, at most `cap` rows a request like the Supabase API. */
const table = (n, cap = 1000) => {
  const calls = [];
  const fetchPage = async (from, to) => {
    calls.push([from, to]);
    const end = Math.min(to, from + cap - 1, n - 1);
    return { data: Array.from({ length: Math.max(0, end - from + 1) }, (_, i) => from + i), error: null };
  };
  return { fetchPage, calls };
};

test('collectPages reads past 500 and past one 1000-row page (B3)', async () => {
  const { fetchPage, calls } = table(2350);
  const { rows, error } = await collectPages(fetchPage);
  assert.equal(error, null);
  assert.equal(rows.length, 2350);
  assert.deepEqual(rows.slice(998, 1002), [998, 999, 1000, 1001]);
  assert.deepEqual(calls, [[0, 999], [1000, 1999], [2000, 2999]]);
});

test('collectPages stops on a short or empty page', async () => {
  assert.equal((await collectPages(table(0).fetchPage)).rows.length, 0);
  const exact = table(2000);
  assert.equal((await collectPages(exact.fetchPage)).rows.length, 2000);
  assert.equal(exact.calls.length, 3);
});

test('collectPages returns the rows read so far and the error', async () => {
  let n = 0;
  const { rows, error } = await collectPages(async (from) => (n++ === 0 ? { data: Array.from({ length: 1000 }, (_, i) => from + i), error: null } : { data: null, error: new Error('boom') }));
  assert.equal(rows.length, 1000);
  assert.equal(error?.message, 'boom');
});

test('collectPages has a page limit as a safety net', async () => {
  const { fetchPage, calls } = table(10_000);
  assert.equal((await collectPages(fetchPage, { pageSize: 100, maxPages: 3 })).rows.length, 300);
  assert.equal(calls.length, 3);
});

test('a long history keeps counting: 1,182 attempts give the full XP and level', () => {
  // P3 in the learner-journey scenarios: two 10-question quizzes a day, score 8, for 591 days.
  const attempts = Array.from({ length: 1182 }, (_, i) => ({ score: 8, total_questions: 10, completed_at: new Date(Date.UTC(2025, 0, 1 + Math.floor(i / 2), 15, i % 2)).toISOString() }));
  assert.equal(xpFromAttempts(attempts), 1182 * 100);
  assert.equal(practiceDays(attempts).size, 591);
  assert.equal(levelFromXp(xpFromAttempts(attempts)).level, levelFromXp(118_200).level);
});

test('home, Progress and the profile read the whole history, not the latest 500', () => {
  for (const file of ['app/page.tsx', 'app/progress/page.tsx', 'lib/quest-data.ts']) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /quiz_attempts[\s\S]{0,200}\.limit\(/, file);
  }
});

test('the page size equals the API row cap, so a full page is never mistaken for the last one', () => {
  const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8');
  assert.equal(Number(/^max_rows\s*=\s*(\d+)/m.exec(config)?.[1]), API_MAX_ROWS);
});

// --- Progress calendar and weekly figure (B4) -------------------------------------------------

const at = (iso, hh = '09:00') => new Date(`${iso}T${hh}:00`);
const keys = (grid) => grid.map(dayKey);

test('the month calendar never drops a day: 30 Nov 2026 is in the November grid', () => {
  const nov = keys(monthGrid(at('2026-11-30')));
  assert.equal(nov.length, 42);
  assert.equal(nov[0], '2026-10-26');
  assert.ok(nov.includes('2026-11-30'));
  assert.equal(nov.at(-1), '2026-12-06');
});

test('every month of 2024-2027 shows all its days in whole Monday-to-Sunday weeks', () => {
  for (let y = 2024; y <= 2027; y++) for (let m = 0; m < 12; m++) {
    const grid = monthGrid(new Date(y, m, 15));
    const last = new Date(y, m + 1, 0).getDate();
    const inMonth = grid.filter((d) => d.getMonth() === m).length;
    assert.equal(inMonth, last, `${y}-${m + 1}`);
    assert.equal(grid.length % 7, 0);
    assert.equal(grid[0].getDay(), 1, 'starts on a Monday');
    assert.ok(grid.length <= 42 && grid.length >= 28);
  }
  assert.ok(keys(monthGrid(at('2026-03-10'))).includes('2026-03-31'));
  assert.ok(keys(monthGrid(at('2026-08-10'))).includes('2026-08-31'));
});

test('February 2027 fits in exactly four weeks', () => {
  assert.equal(monthGrid(at('2027-02-10')).length, 28);
});

test('days practised this week count Monday to today; last week is the whole week before', () => {
  // Thu 3 Dec 2026: practised Mon 30 Nov, Wed 2 Dec, Thu 3 Dec, and Sat 28 / Sun 29 Nov last week.
  const days = new Set(['2026-11-24', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-02', '2026-12-03', '2026-12-05']);
  assert.equal(dayKey(weekStart(at('2026-12-03'))), '2026-11-30');
  assert.equal(practiceDaysThisWeek(days, at('2026-12-03', '21:00')), 3);
  assert.equal(practiceDaysLastWeek(days, at('2026-12-03')), 3);
  // On a Monday the week has just started.
  assert.equal(practiceDaysThisWeek(days, at('2026-11-30')), 1);
  // A Sunday belongs to the week that started the Monday before.
  assert.equal(dayKey(weekStart(at('2026-11-29'))), '2026-11-23');
});

test('the calendar counts are this month only, not the whole history', () => {
  const quiz = (iso) => ({ score: 5, total_questions: 10, completed_at: at(iso, '17:30').toISOString() });
  const attempts = [quiz('2026-10-31'), quiz('2026-11-02'), quiz('2026-11-02'), quiz('2026-11-30'), quiz('2026-12-01')];
  const days = practiceDays(attempts);
  assert.deepEqual(monthPractice(attempts, days, at('2026-11-15')), { days: 2, quizzes: 3 });
});

test('Progress shows the week and month figures, not the all-time day count', () => {
  const src = readFileSync(new URL('../app/progress/page.tsx', import.meta.url), 'utf8');
  assert.match(src, /weekPractice\(attempts, today\)/);
  assert.doesNotMatch(src, /days\.size/);
  assert.doesNotMatch(src, /function monthGrid/);
});

test('weekPractice: Monday to Sunday in SAST, days of 7, questions and accuracy (decision 0050)', async () => {
  const { weekPractice } = await import('../lib/quest.ts');
  const a = (completed_at, score = 7) => ({ score, total_questions: 10, completed_at });
  const attempts = [
    a('2026-11-22T21:30:00Z'), // Sun 22 Nov 23:30 SAST: last week
    a('2026-11-22T22:30:00Z', 5), // Mon 23 Nov 00:30 SAST: this week
    a('2026-11-25T15:00:00Z', 9), a('2026-11-25T16:00:00Z', 6),
    a('2026-11-29T21:00:00Z', 10), // Sun 29 Nov 23:00 SAST
    a('2026-11-29T22:30:00Z'), // Mon 30 Nov: next week
    { score: 3, total_questions: 10, completed_at: null },
  ];
  assert.deepEqual(weekPractice(attempts, new Date('2026-11-26T10:00:00+02:00')), { days: 3, questions: 40, accuracy: 75 });
  assert.deepEqual(weekPractice([], new Date('2026-11-26T10:00:00+02:00')), { days: 0, questions: 0, accuracy: null });
});

// --- Pages left open past midnight (B9) ------------------------------------------------------

test('msUntilNextDay points just past the next local midnight', async () => {
  const { msUntilNextDay } = await import('../lib/quest.ts');
  const at = (iso) => new Date(`${iso}`);
  const wait = msUntilNextDay(at('2026-08-09T23:55:00'));
  assert.equal(wait, 5 * 60 * 1000 + 1000);
  assert.equal(dayKey(new Date(at('2026-08-09T23:55:00').getTime() + wait)), '2026-08-10');
  assert.equal(msUntilNextDay(at('2026-12-31T00:00:00')), 24 * 3600 * 1000 + 1000);
});

test('home, Progress and the app bar take today from useToday, not a date frozen at mount', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  for (const f of ['app/page.tsx', 'app/progress/page.tsx', 'components/AppShell.tsx']) {
    const src = read(f);
    assert.match(src, /const today = useToday\(\);/, f);
    assert.doesNotMatch(src, /useMemo\(\(\) => new Date\(\), \[\]\)/, f);
  }
  const shell = read('components/AppShell.tsx');
  assert.match(shell, /currentTerm\(today\)/);
  assert.match(shell, /calendarStatus\(learner\?\.grade, today\)/);
  assert.doesNotMatch(shell, /new Date\(\)\.toLocaleDateString/);
  const home = read('app/page.tsx');
  assert.match(home, /\}, \[day\]\);/, 'server data is read again when the day changes');
  assert.match(home, /<ReportBanner key=/);
});

test('practice days and "today" are South African days in a UTC or SAST process (B8)', async () => {
  const { practiceDays, practisedToday, weekStart, saDay } = await import('../lib/quest.ts');
  const before = process.env.TZ;
  try {
    for (const zone of ['UTC', 'Africa/Johannesburg']) {
      process.env.TZ = zone;
      const afterMidnight = new Date('2026-12-08T22:30:00Z'); // 00:30 SAST on 9 Dec
      assert.equal(saDay(afterMidnight), '2026-12-09', zone);
      assert.deepEqual([...practiceDays([{ score: 5, total_questions: 10, completed_at: '2026-12-08T22:30:00Z' }])], ['2026-12-09'], zone);
      assert.equal(practisedToday(new Set(['2026-12-09']), afterMidnight), true, zone);
      assert.equal(dayKey(weekStart(new Date('2026-12-06T22:30:00Z'))), '2026-12-07', `${zone}: Monday 00:30 SAST starts the week`);
    }
  } finally {
    process.env.TZ = before;
  }
});

// --- Small items (B16) -----------------------------------------------------------------------

test('only completed quizzes earn XP', () => {
  const done = { score: 7, total_questions: 10, completed_at: '2026-12-03T15:00:00Z' };
  const halfway = { score: 4, total_questions: 10, completed_at: null };
  assert.equal(xpFromAttempts([done]), 90);
  assert.equal(xpFromAttempts([halfway]), 0);
  assert.equal(xpFromAttempts([done, halfway]), 90);
});

test('the app bar shows no label until the grade (and a matric\'s own papers) are known', () => {
  const shell = readFileSync(new URL('../components/AppShell.tsx', import.meta.url), 'utf8');
  assert.match(shell, /useState<[^>]*\| null \| undefined>\(undefined\)/);
  assert.match(shell, /const loadingLabel = learner === undefined \|\| \(examTerm && ownPapers\?\.day !== day\);/);
  assert.match(shell, /const termLabel = loadingLabel \? ''/);
  assert.match(shell, /setLearner\(null\);/, 'no profile: stop loading');
  assert.match(shell, /\.catch\(\(\) => \{ if \(!cancelled\) setOwnPapers\(\{ day, done: false \}\); \}\)/, 'a failed read still ends loading');
});
