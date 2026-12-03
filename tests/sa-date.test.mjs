import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { saDay, saMidnight } from '../lib/sa-date.ts';
import { currentTerm, holidayOn, schoolYear } from '../lib/school-calendar.ts';
import { practiceDays, practisedToday } from '../lib/quest.ts';

// 00:30 SAST on closing day 2026 is still 8 Dec in UTC.
const AFTER_MIDNIGHT = new Date('2026-12-08T22:30:00Z');

for (const zone of ['UTC', 'Africa/Johannesburg', 'America/Sao_Paulo']) {
  test(`in a ${zone} process, "today" is the South African day`, () => {
    const before = process.env.TZ;
    process.env.TZ = zone;
    try {
      assert.equal(saDay(AFTER_MIDNIGHT), '2026-12-09');
      assert.equal(saDay('2026-12-09T21:59:59Z'), '2026-12-09');
      assert.equal(saDay('2026-12-09T22:00:00Z'), '2026-12-10');
      const m = saMidnight(AFTER_MIDNIGHT);
      assert.deepEqual([m.getFullYear(), m.getMonth() + 1, m.getDate(), m.getHours()], [2026, 12, 9, 0]);
      assert.equal(schoolYear(AFTER_MIDNIGHT)?.year, 2026);
      assert.equal(currentTerm(AFTER_MIDNIGHT)?.week, 10);
      assert.equal(holidayOn(new Date('2026-12-15T22:30:00Z'))?.name, 'Day of Reconciliation');
      assert.deepEqual([...practiceDays([{ score: 5, total_questions: 10, completed_at: '2026-12-08T22:30:00Z' }])], ['2026-12-09']);
      assert.equal(practisedToday(new Set(['2026-12-09']), AFTER_MIDNIGHT), true);
    } finally {
      process.env.TZ = before;
    }
  });
}

test('server and lib date code reads "today" through lib/sa-date.ts, not toISOString() or local fields', () => {
  for (const file of ['lib/exam-dates.ts', 'lib/alerts.ts', 'lib/report-prompt.ts', 'app/api/rewrites/route.ts', 'lib/quest-data.ts']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)|toISOString\(\)\.slice\(0, 10\)/, file);
    assert.doesNotMatch(source, /new Date\((now|today|d)\.getFullYear\(\)/, file);
  }
});

test('the next South African midnight is counted from the SA day, in any process zone', async () => {
  const { msUntilNextSaDay } = await import('../lib/sa-date.ts');
  const before = process.env.TZ;
  for (const zone of ['UTC', 'Africa/Johannesburg']) {
    process.env.TZ = zone;
    assert.equal(msUntilNextSaDay(new Date('2026-08-09T21:55:00Z')), 5 * 60_000, `${zone}: 23:55 SAST`);
    assert.equal(msUntilNextSaDay(new Date('2026-08-09T22:00:00Z')), 86_400_000, `${zone}: 00:00 SAST`);
  }
  process.env.TZ = before;
});

test('the home page and Progress take today from useToday, which rolls over at midnight (B9)', () => {
  for (const file of ['app/page.tsx', 'app/progress/page.tsx']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.match(source, /const today = useToday\(\);/, file);
    assert.doesNotMatch(source, /useMemo\(\(\) => new Date\(\), \[\]\)/, file);
  }
});
