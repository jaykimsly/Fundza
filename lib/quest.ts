/**
 * Motivation layer: XP, levels and streaks derived only from real practice records
 * (`quiz_attempts`). Nothing here is stored; it is recalculated from history, so it
 * can never drift from what the learner actually did.
 */

export type QuizAttempt = { score: number | null; total_questions: number | null; completed_at: string | null };

export const XP_PER_CORRECT = 10;
export const XP_PER_COMPLETED_QUIZ = 20;

export function xpFromAttempts(attempts: QuizAttempt[]) {
  return attempts.reduce((sum, a) => sum + Math.max(0, Number(a.score || 0)) * XP_PER_CORRECT + (a.completed_at ? XP_PER_COMPLETED_QUIZ : 0), 0);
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

/** Set of local-date keys (YYYY-MM-DD) on which the learner completed practice. */
export function practiceDays(attempts: QuizAttempt[]) {
  return new Set(attempts.filter((a) => a.completed_at).map((a) => dayKey(new Date(a.completed_at as string))));
}

/** Consecutive days with practice, ending today (or yesterday, so a streak survives until tonight). */
export function currentStreak(days: Set<string>, today = new Date()) {
  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(dayKey(cursor))) { streak += 1; cursor.setDate(cursor.getDate() - 1); }
  return streak;
}

export function practisedToday(days: Set<string>, today = new Date()) {
  return days.has(dayKey(today));
}

export { dayKey };
