import type { SupabaseClient } from '@supabase/supabase-js';
import { calendarFacts, currentTerm, gradeTermPhase, type CalendarFacts } from '@/lib/school-calendar';
import { saDay, saMidnight } from '@/lib/sa-date';

export type ExamWindow = {
  id: string;
  name: string;
  short_name: string;
  kind: string;
  start_date: string;
  end_date: string;
  scope: 'national' | 'provincial' | 'district';
  province: string | null;
  district: string | null;
  source: string;
  verified: boolean;
  status: 'live' | 'upcoming';
  days: number;
};

export type ExamPaper = {
  id: string;
  window_id: string | null;
  exam_type: string;
  exam_date: string;
  start_time: string;
  duration_minutes: number;
  session: string;
  subject_name: string;
  paper: string;
  scope: string;
  province: string | null;
  district: string | null;
  mine: boolean;
};

export type ExamDates = {
  grade: number | null;
  province: string | null;
  district: string | null;
  term: { year: number; term: number; week: number; weeks: number; phase: string; label: string } | null;
  windows: ExamWindow[];
  papers: ExamPaper[];
} & CalendarFacts;

const DAY = 86_400_000;
const today0 = (d: Date) => saMidnight(d).getTime();
const toTime = (iso: string) => new Date(`${iso}T00:00:00`).getTime();

/** Does a scoped row apply to this learner's province/district? National rows apply to everyone. */
function inScope(row: { scope: string; province: string | null; district: string | null }, province: string | null, district: string | null) {
  if (row.scope === 'national') return true;
  if (row.scope === 'provincial') return !!province && row.province === province;
  return !!province && !!district && row.province === province && row.district === district;
}

/** DBE timetables abbreviate language levels ("siSwati HL", "English FAL"); expand before comparing. */
const ABBREVIATIONS: Array<[RegExp, string]> = [
  [/\bHL\b/gi, 'home language'],
  [/\bFAL\b/gi, 'first additional language'],
  [/\bSAL\b/gi, 'second additional language'],
  [/\bCAT\b/g, 'computer applications technology'],
  [/\bIT\b/g, 'information technology'],
  [/\bLO\b/g, 'life orientation'],
];
const norm = (s: string) => ABBREVIATIONS.reduce((acc, [re, full]) => acc.replace(re, full), s).toLowerCase().replace(/[^a-z]/g, '');

/** True when a timetable subject (DBE wording) is exactly one of the learner's subjects. */
export function matchesSubject(timetableSubject: string, learnerSubjects: string[]) {
  const t = norm(timetableSubject);
  return learnerSubjects.some((s) => norm(s) === t);
}

/**
 * Exam windows and per-paper dates that apply to a grade/province/district, from today on.
 * `subjects` (learner subject names) marks which papers are the learner's own.
 */
export async function getExamDates(
  supabase: SupabaseClient,
  opts: { grade: number | null; province: string | null; district: string | null; subjects?: string[]; today?: Date },
): Promise<ExamDates> {
  const today = opts.today ?? new Date();
  const t = today0(today);
  const fromIso = saDay(today);

  const [{ data: windowRows, error: wErr }, { data: paperRows, error: pErr }] = await Promise.all([
    supabase.from('assessment_windows').select('id, name, short_name, kind, grades, start_date, end_date, scope, province, district, source, verified').gte('end_date', fromIso).order('start_date'),
    opts.grade
      ? supabase.from('exam_timetable').select('id, window_id, exam_type, exam_date, start_time, duration_minutes, session, subject_name, paper, scope, province, district, grade_number').eq('grade_number', opts.grade).gte('exam_date', fromIso).order('exam_date').order('start_time').limit(400)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (wErr) throw wErr;
  if (pErr) throw pErr;

  const windows: ExamWindow[] = (windowRows || [])
    .filter((w) => !opts.grade || (w.grades as number[]).includes(opts.grade))
    .filter((w) => inScope(w, opts.province, opts.district))
    .map((w) => {
      const start = toTime(w.start_date);
      const live = start <= t;
      return {
        id: w.id, name: w.name, short_name: w.short_name, kind: w.kind, start_date: w.start_date, end_date: w.end_date,
        scope: w.scope, province: w.province, district: w.district, source: w.source, verified: w.verified,
        status: live ? 'live' as const : 'upcoming' as const,
        days: live ? Math.ceil((toTime(w.end_date) - t) / DAY) : Math.ceil((start - t) / DAY),
      };
    });

  const subjects = opts.subjects || [];
  const papers: ExamPaper[] = (paperRows || [])
    .filter((p) => inScope(p, opts.province, opts.district))
    .map((p) => ({ ...p, mine: subjects.length ? matchesSubject(p.subject_name, subjects) : false }));

  const term = currentTerm(today);
  const phase = term ? gradeTermPhase(opts.grade, term.term) : null;
  return {
    grade: opts.grade, province: opts.province, district: opts.district,
    term: term && phase ? { year: term.year, term: term.term, week: Math.min(term.week, term.weeks), weeks: term.weeks, phase: phase.phase, label: phase.label } : null,
    windows, papers,
    ...calendarFacts(today),
  };
}

/**
 * Whether NSC papers are still ahead: the learner's own papers when their subjects are known, else
 * any paper for the grade (papers are listed from today on).
 */
export function examPapersLeft(dates: Pick<ExamDates, 'papers'> | null, hasSubjects: boolean): boolean {
  const papers = dates?.papers ?? [];
  return hasSubjects ? papers.some((p) => p.mine) : papers.length > 0;
}

/**
 * True once a matric has written their own last paper while Term 4 is still NSC finals. The home page
 * and the app bar both pass it to matricStage, so they switch to "results pending" on the same day.
 */
export function ownPapersDone(dates: Pick<ExamDates, 'term' | 'papers'> | null, hasSubjects: boolean): boolean {
  return dates?.term?.phase === 'final_exams' && !examPapersLeft(dates, hasSubjects);
}

/** The signed-in learner's grade, province, district and subject names (or nulls). */
export async function learnerContext(supabase: SupabaseClient) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: student } = await supabase
    .from('students')
    .select('id, grade, school_province, grades(grade_number), schools(province, district)')
    .eq('auth_user_id', user.id)
    .maybeSingle();
  if (!student) return null;
  const { data: subjects } = await supabase.from('student_subjects').select('subject_id, subjects_catalog(name)').eq('student_id', student.id);
  const school = student.schools as unknown as { province: string | null; district: string | null } | null;
  const grades = student.grades as unknown as { grade_number: number } | null;
  return {
    studentId: student.id as string,
    grade: (grades?.grade_number ?? student.grade ?? null) as number | null,
    province: (school?.province ?? student.school_province ?? null) as string | null,
    district: (school?.district ?? null) as string | null,
    subjects: (subjects || []).map((s) => ({ id: s.subject_id as string, name: (s.subjects_catalog as unknown as { name: string } | null)?.name || '' })).filter((s) => s.name),
  };
}
