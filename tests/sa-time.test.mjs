// Runs as a Vercel function would: in UTC. node --test gives each file its own process.
process.env.TZ = 'UTC';

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { saToday, saWallClock } from '../lib/sa-time.ts';
import { ACADEMIC_YEARS, TERMS, currentTerm, calendarStatus } from '../lib/school-calendar.ts';
import { reportAcademicYear, reportPromptState } from '../lib/school-progress.ts';

const instant = (iso) => new Date(iso);
const g11 = [{ academic_year: 2026, grade: 11, passed: null, confirmed_at: '2026-01-14T00:00:00Z' }];
const rows = (snoozes = []) => ({ enrolments: { data: g11 }, jobs: { data: [{ term: 'Term 3', academic_year: 2026 }] }, snoozes: { data: snoozes } });

test('the process really is in UTC', () => {
  assert.equal(new Date('2026-12-08T23:30:00Z').getDate(), 8);
});

test('saWallClock and saToday read South African time in a UTC process (B8)', () => {
  // 01:30 SAST on 9 Dec is still 8 Dec in UTC.
  const at = instant('2026-12-08T23:30:00Z');
  assert.equal(saToday(at), '2026-12-09');
  const wall = saWallClock(at);
  assert.deepEqual([wall.getFullYear(), wall.getMonth() + 1, wall.getDate(), wall.getHours(), wall.getMinutes()], [2026, 12, 9, 1, 30]);
  assert.equal(saToday(instant('2026-12-09T21:59:59Z')), '2026-12-09');
  assert.equal(saToday(instant('2026-12-09T22:00:00Z')), '2026-12-10');
});

test('closing day starts at midnight SAST on the server: Term 4 is asked at 01:30 on 9 Dec', () => {
  const now = instant('2026-12-08T23:30:00Z');
  const utc = reportPromptState(rows(), { schema: 'ready', currentGrade: 11, today: now, years: ACADEMIC_YEARS, terms: TERMS });
  assert.equal(utc.prompt, null, 'without the fix the server is still on 8 Dec (Term 3 already uploaded)');
  const sa = reportPromptState(rows(), { schema: 'ready', currentGrade: 11, today: saWallClock(now), now, years: ACADEMIC_YEARS, terms: TERMS });
  assert.equal(sa.prompt?.term, 4);
});

test('a snooze ends at its real instant, not shifted by the wall clock', () => {
  const now = instant('2026-12-15T10:00:00Z'); // 12:00 SAST
  const snooze = (until) => [{ academic_year: 2026, term: 4, snoozed_until: until }];
  const state = (until) => reportPromptState(rows(snooze(until)), { schema: 'ready', currentGrade: 11, today: saWallClock(now), now, years: ACADEMIC_YEARS, terms: TERMS });
  // Ends 11:00 UTC (13:00 SAST): still snoozed at 10:00 UTC, though the wall clock reads 12:00.
  assert.equal(state('2026-12-15T11:00:00Z').prompt?.snoozedUntil, '2026-12-15T11:00:00Z');
  assert.equal(state('2026-12-15T09:59:00Z').prompt?.snoozedUntil, null);
});

test('labels and filing on the server use the South African day', () => {
  // 13 Jan 2027 00:30 SAST: Term 1 has started in South Africa, not yet in UTC.
  const now = instant('2027-01-12T22:30:00Z');
  assert.equal(currentTerm(now), null);
  assert.equal(currentTerm(saWallClock(now))?.term, 1);
  assert.equal(calendarStatus(11, saWallClock(now)), null);
  // A Term 4 report at 00:30 SAST on 13 Jan is still last year's either way; a Term 1 report is 2027 only in SA time.
  assert.equal(reportAcademicYear('Term 1', now, ACADEMIC_YEARS, TERMS), 2026);
  assert.equal(reportAcademicYear('Term 1', saWallClock(now), ACADEMIC_YEARS, TERMS), 2027);
});

test('server routes take the day from South African time, never from new Date() or toISOString()', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.match(read('lib/report-prompt.ts'), /today: saWallClock\(now\), now/);
  assert.match(read('lib/report-prompt.ts'), /saToday\(now\) === prompt\.closingDay/);
  assert.match(read('lib/alerts.ts'), /now = saWallClock\(\)/);
  assert.match(read('lib/exam-dates.ts'), /opts\.today \?\? saWallClock\(\)/);
  assert.doesNotMatch(read('lib/exam-dates.ts'), /toISOString\(\)\.slice\(0, 10\)/);
  assert.match(read('app/api/analyze/route.ts'), /reportAcademicYear\(term, saWallClock\(\)/);
  assert.doesNotMatch(read('app/api/rewrites/route.ts'), /toISOString\(\)\.slice\(0, 10\)/);
});
