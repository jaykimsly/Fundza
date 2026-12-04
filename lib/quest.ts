/**
 * Motivation layer: XP, levels and streaks derived only from real practice records
 * (`quiz_attempts`). Nothing here is stored; it is recalculated from history, so it
 * can never drift from what the learner actually did. Days are South African days (lib/sa-time.ts),
 * whatever the browser's time zone.
 */
import { saToday, saWallClock } from './sa-time.ts';

/** The South African day (YYYY-MM-DD) of an instant. */
export const saDay = (at: Date | string) => saToday(at instanceof Date ? at : new Date(at));
/** Local midnight of the South African day of an instant, for day arithmetic with local fields. */
const saMidnight = (at: Date) => { const d = saWallClock(at); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };

export type QuizAttempt = { score: number | null; total_questions: number | null; completed_at: string | null };

export const XP_PER_CORRECT = 10;
export const XP_PER_COMPLETED_QUIZ = 20;

export function xpFromAttempts(attempts: QuizAttempt[]) {
  // Only completed quizzes earn XP: a quiz left half-way earns nothing until it is finished.
  return attempts.reduce((sum, a) => sum + (a.completed_at ? Math.max(0, Number(a.score || 0)) * XP_PER_CORRECT + XP_PER_COMPLETED_QUIZ : 0), 0);
}

/** Levels start at 0, 100, 300, 600, 1000 XP … — each level needs 100 XP more than the one before. */
export function levelFromXp(xp: number) {
  let level = 1;
  let floor = 0;
  let step = 100;
  while (xp >= floor + step) { floor += step; level += 1; step += 100; }
  return { level, intoLevel: xp - floor, levelSize: step, toNext: floor + step - xp };
}

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Set of South African day keys (YYYY-MM-DD) on which the learner completed practice. */
export function practiceDays(attempts: QuizAttempt[]) {
  return new Set(attempts.filter((a) => a.completed_at).map((a) => saDay(a.completed_at as string)));
}

/** Consecutive days with practice, ending today (or yesterday, so a streak survives until tonight). */
export function currentStreak(days: Set<string>, today = new Date()) {
  const cursor = saMidnight(today);
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(dayKey(cursor))) { streak += 1; cursor.setDate(cursor.getDate() - 1); }
  return streak;
}

export function practisedToday(days: Set<string>, today = new Date()) {
  return days.has(saDay(today));
}

/** Milliseconds from `now` until the next local midnight (plus a second, so the new day has begun). */
export function msUntilNextDay(now = new Date()) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime() + 1000;
}

/** Monday of the week a day falls in (weeks run Monday to Sunday, like the Progress calendar). */
export function weekStart(today = new Date()) {
  const d = saMidnight(today);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

/** Days practised in the week of `today`, Monday up to and including today. */
export function practiceDaysThisWeek(days: Set<string>, today = new Date()) {
  const cursor = weekStart(today);
  const end = saMidnight(today);
  let count = 0;
  for (let i = 0; i < 7 && cursor <= end; i++, cursor.setDate(cursor.getDate() + 1)) if (days.has(dayKey(cursor))) count += 1;
  return count;
}

/** Days practised in the whole week before the week of `today`. */
export function practiceDaysLastWeek(days: Set<string>, today = new Date()) {
  const sunday = weekStart(today);
  sunday.setDate(sunday.getDate() - 1);
  return practiceDaysThisWeek(days, sunday);
}

/**
 * This week's practice (decision 0050), Monday to Sunday in South African time: days practised out of
 * 7, questions answered and accuracy (null with no questions) over the quizzes completed this week.
 */
export function weekPractice(attempts: QuizAttempt[], today = new Date()) {
  const start = weekStart(today);
  const keys = new Set(Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return dayKey(d); }));
  const week = attempts.filter((a) => a.completed_at && keys.has(saDay(a.completed_at)));
  const questions = week.reduce((sum, a) => sum + Number(a.total_questions || 0), 0);
  const correct = week.reduce((sum, a) => sum + Number(a.score || 0), 0);
  return { days: practiceDays(week).size, questions, accuracy: questions ? Math.round((correct / questions) * 100) : null };
}

/** Practice days and completed quizzes in the month of `today`. */
export function monthPractice(attempts: QuizAttempt[], days: Set<string>, today = new Date()) {
  const prefix = saDay(today).slice(0, 8);
  return {
    days: [...days].filter((k) => k.startsWith(prefix)).length,
    quizzes: attempts.filter((a) => a.completed_at && saDay(a.completed_at).startsWith(prefix)).length,
  };
}

/**
 * The Monday-first calendar for the month of `today`: from the Monday on or before the 1st to the
 * Sunday on or after the last day, so 4 to 6 whole weeks and no day of the month is left out.
 */
export function monthGrid(today = new Date()) {
  const day = saMidnight(today);
  const first = new Date(day.getFullYear(), day.getMonth(), 1);
  const last = new Date(day.getFullYear(), day.getMonth() + 1, 0);
  const start = weekStart(first);
  const cells = Math.ceil(((first.getDay() + 6) % 7 + last.getDate()) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
}

/** Rows a Supabase API request returns at most (`max_rows` in supabase/config.toml; a test keeps them equal). */
export const API_MAX_ROWS = 1000;

/**
 * Reads every row of a query page by page (the API returns at most API_MAX_ROWS a request), so
 * XP, levels and practice days count a learner's whole history. Stops at the first short page, an
 * error, or `maxPages` as a safety net.
 */
export async function collectPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  { pageSize = API_MAX_ROWS, maxPages = 100 }: { pageSize?: number; maxPages?: number } = {},
): Promise<{ rows: T[]; error: unknown }> {
  const rows: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const { data, error } = await fetchPage(page * pageSize, (page + 1) * pageSize - 1);
    if (error) return { rows, error };
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return { rows, error: null };
}

export { dayKey };
