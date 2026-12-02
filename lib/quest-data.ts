import { supabase } from '@/lib/supabase';
import { currentStreak, dayKey, levelFromXp, practiceDays, xpFromAttempts, type QuizAttempt } from '@/lib/quest';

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
    questionsToday: attempts.filter((a) => a.completed_at && dayKey(new Date(a.completed_at)) === dayKey(today)).reduce((sum, a) => sum + Number(a.total_questions || 0), 0),
    quizzesCompleted: attempts.filter((a) => a.completed_at).length,
  };
}

/** Loads a learner's practice history and derives XP, level and streak. */
export async function loadQuestStats(studentId: string): Promise<QuestStats> {
  const { data, error } = await supabase
    .from('quiz_attempts')
    .select('score, total_questions, completed_at')
    .eq('student_id', studentId)
    .order('completed_at', { ascending: false })
    .limit(500);
  if (error) console.error('Could not load practice history', error);
  return questStatsFrom((data as QuizAttempt[]) || []);
}
