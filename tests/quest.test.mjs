import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { API_MAX_ROWS, collectPages, levelFromXp, practiceDays, xpFromAttempts } from '../lib/quest.ts';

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
