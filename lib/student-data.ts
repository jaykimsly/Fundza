import { supabase } from '@/lib/supabase';

export type StudentSubjectWithCatalog = {
  id: string;
  student_id: string;
  subject_id: string;
  current_percentage: number;
  target_percentage: number;
  priority: 'critical' | 'high' | 'medium' | 'low';
  subjects_catalog: {
    id: string;
    name: string;
    code: string;
    category: string;
    is_compulsory: boolean;
  } | null;
};

export async function getCurrentStudent() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { session: null, student: null, subjects: [] as StudentSubjectWithCatalog[] };

  const { data: student, error } = await supabase
    .from('students')
    .select('*, schools(id, name, province, district, municipality, area), grades(id, grade_number, description)')
    .eq('auth_user_id', session.user.id)
    .maybeSingle();

  if (error) throw error;
  if (!student) return { session, student: null, subjects: [] as StudentSubjectWithCatalog[] };

  const { data: subjects, error: subjectsError } = await supabase
    .from('student_subjects')
    .select('id, student_id, subject_id, current_percentage, target_percentage, priority, subjects_catalog(id, name, code, category, is_compulsory)')
    .eq('student_id', student.id)
    .order('subject_id');

  if (subjectsError) throw subjectsError;

  return {
    session,
    student,
    subjects: (subjects || []) as unknown as StudentSubjectWithCatalog[],
  };
}

export function getLevel(percentage: number) {
  if (percentage >= 80) return 7;
  if (percentage >= 70) return 6;
  if (percentage >= 60) return 5;
  if (percentage >= 50) return 4;
  if (percentage >= 40) return 3;
  if (percentage >= 30) return 2;
  return 1;
}

/** APS: NSC levels of the best six subjects, Life Orientation excluded (max 42). */
export function apsFromMarks(marks: { code?: string | null; percentage: number }[]) {
  return marks
    .filter(m => m.code !== 'LIFE_ORI')
    .map(m => getLevel(Number(m.percentage || 0)))
    .sort((a, b) => b - a)
    .slice(0, 6)
    .reduce((sum, level) => sum + level, 0);
}

/**
 * A finished matric's results from their saved marks (the NSC statement once added): how many subjects
 * have a mark, the APS, and the subjects below the pass mark that a supplementary exam can fix (a Home
 * Language under 40%, any other examined subject under 30%; Life Orientation has no exam). Not an
 * official result.
 */
export function nscSummary(subjects: Array<{ current_percentage: number | null; subjects_catalog: { name: string; code: string } | null }>) {
  const marked = subjects.filter(s => Number(s.current_percentage || 0) > 0);
  const homeLanguage = (s: (typeof marked)[number]) => /home language/i.test(s.subjects_catalog?.name || '') || /_HL$/.test(s.subjects_catalog?.code || '');
  const rewrites = marked
    .filter(s => s.subjects_catalog?.code !== 'LIFE_ORI' && Number(s.current_percentage) < (homeLanguage(s) ? 40 : 30))
    .map(s => s.subjects_catalog?.name || 'Subject');
  return { marked: marked.length, aps: marked.length ? apsFromMarks(marked.map(s => ({ code: s.subjects_catalog?.code, percentage: Number(s.current_percentage) }))) : null, rewrites };
}

export function calculateAps(subjects: StudentSubjectWithCatalog[]) {
  return apsFromMarks(subjects.map(s => ({ code: s.subjects_catalog?.code, percentage: s.current_percentage })));
}
