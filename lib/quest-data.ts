import { supabase } from '@/lib/supabase';
import { collectPages, currentStreak, levelFromXp, practiceDays, xpFromAttempts, type QuizAttempt } from '@/lib/quest';
import { saDay } from '@/lib/sa-date';

export type QuestStats = {
  attempts: QuizAttempt[];
  days: Set<string>;
  xp: number;
  level: ReturnType<typeof levelFromXp>;
  streak: number;
  questionsToday: number;
  quizzesCompleted: number;
};

export function questStatsFrom(attempts: QuizAttempt[], today = new Date()): QuestStats {
  const days = practiceDays(attempts);
  const xp = xpFromAttempts(attempts);
  return {
    attempts,
    days,
    xp,
    level: levelFromXp(xp),
    streak: currentStreak(days, today),
    questionsToday: attempts.filter((a) => a.completed_at && saDay(a.completed_at) === saDay(today)).reduce((sum, a) => sum + Number(a.total_questions || 0), 0),
    quizzesCompleted: attempts.filter((a) => a.completed_at).length,
  };
}

/** All of a learner's quiz attempts, newest first (id breaks ties so pages never overlap). */
export async function loadAllAttempts(studentId: string): Promise<QuizAttempt[]> {
  const { rows, error } = await collectPages<QuizAttempt>((from, to) => supabase
    .from('quiz_attempts')
    .select('score, total_questions, completed_at')
    .eq('student_id', studentId)
    .order('completed_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to));
  if (error) console.error('Could not load practice history', error);
  return rows;
}

/** Loads a learner's practice history and derives XP, level and streak. */
export async function loadQuestStats(studentId: string): Promise<QuestStats> {
  return questStatsFrom(await loadAllAttempts(studentId));
}
