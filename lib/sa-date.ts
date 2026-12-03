/**
 * Fundza's one rule for "which day is it": the South African calendar day (Africa/Johannesburg),
 * whatever timezone the process runs in. Vercel functions run in UTC and browsers in the learner's
 * zone, so `new Date().getDate()` or `toISOString().slice(0, 10)` can be a day off for two hours
 * after midnight. Every comparison of "today" with a calendar date goes through these helpers.
 *
 * No imports, so node --test can load it from the lib files that use it.
 */

export const SA_TIME_ZONE = 'Africa/Johannesburg';

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: SA_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** The South African calendar day (YYYY-MM-DD) of an instant. */
export function saDay(at: Date | string | number = new Date()): string {
  return dayFormat.format(at instanceof Date ? at : new Date(at));
}

/**
 * Local midnight of the South African day of `at`, for date maths with `new Date('YYYY-MM-DDT00:00:00')`,
 * `getDate()` and `setDate()` the way the calendar helpers do it. Correct in any process zone from
 * UTC-12 to UTC+2 (Vercel's UTC and South African browsers included).
 */
export function saMidnight(at: Date | string | number = new Date()): Date {
  return new Date(`${saDay(at)}T00:00:00`);
}

const DAY = 86_400_000;

/** Milliseconds from `now` to the next South African midnight (South Africa keeps UTC+2 all year). */
export function msUntilNextSaDay(now: Date = new Date()): number {
  return new Date(`${saDay(now)}T00:00:00+02:00`).getTime() + DAY - now.getTime();
}
