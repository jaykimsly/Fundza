import type { SupabaseClient } from '@supabase/supabase-js';
import { PUBLIC_HOLIDAYS, schoolYear, type SchoolHoliday } from '@/lib/school-calendar';
import { saDay } from '@/lib/sa-date';
import {
  carryOverSubjects, festiveReportResult, festiveSessions, holidayStudyDays, isTerm4Label, spreadSessions,
  type FestiveReportResult, type PlanGap, type PlanSession, type PlanSubject, type PlanTopic,
} from '@/lib/school-progress';

/**
 * The festive "Get ready for Grade N+1" plan (decision 0039), built only from curriculum topics,
 * report marks and the learner's own practice results. Nothing here is sent to an AI provider
 * (decision 0013): no learner report or name leaves the database for this plan.
 */
export type FestivePlan = {
  grade: number;
  /** The grade the plan prepares for (the same grade when repeating). */
  targetGrade: number;
  repeating: boolean;
  /** true once a Term 4 report shows a pass; until then the plan assumes one. */
  passShown: boolean;
  /** The Term 4 report against the promotion rule ('unknown' with no Term 4 report or too few marks). */
  reportResult: FestiveReportResult;
  report: { term: string; academicYear: number } | null;
  /** Subjects with topics; `topics` empty means topics coming soon (or, when repeating, no practice yet). */
  subjects: PlanSubject[];
  gaps: PlanGap[];
  sessions: Array<{ day: string; item: PlanSession }>;
  studyDays: number;
  includePublicHolidays: boolean;
  breakEnd: string;
};

type ReportSubject = { name?: string; normalized_subject_name?: string | null; percentage?: number | null; weak_topics?: unknown };
type ProgressRow = { percentage: number | null; attempts: number | null; topics: { id: string; name: string; subject_id: string; grade_number: number | null } | null };

const GAP_MARK = 50;
const WEAK_TOPICS_PER_SUBJECT = 3;

export const festivePrefsKey = (studentId: string) => `fundza_festive_${studentId}`;

/** Per-learner switches kept in the browser: repeating the grade, and studying on public holidays. */
export function readFestivePrefs(studentId: string): { repeating: boolean; includePublicHolidays: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem(festivePrefsKey(studentId)) || '{}');
    return { repeating: raw.repeating === true, includePublicHolidays: raw.includePublicHolidays === true };
  } catch {
    return { repeating: false, includePublicHolidays: false };
  }
}

export function writeFestivePrefs(studentId: string, prefs: { repeating: boolean; includePublicHolidays: boolean }) {
  try { localStorage.setItem(festivePrefsKey(studentId), JSON.stringify(prefs)); } catch { /* private mode: keep in memory only */ }
}

const weakestTopics = (rows: ProgressRow[], subjectId: string, limit: number): PlanTopic[] => rows
  .filter((r) => r.topics?.subject_id === subjectId && Number(r.attempts || 0) > 0)
  .sort((a, b) => Number(a.percentage || 0) - Number(b.percentage || 0))
  .slice(0, limit)
  .map((r) => ({ id: r.topics!.id, name: r.topics!.name }));

export async function loadFestivePlan(
  supabase: SupabaseClient,
  { studentId, grade, holiday, repeating, includePublicHolidays, today = new Date() }: {
    studentId: string; grade: 10 | 11; holiday: SchoolHoliday; repeating: boolean; includePublicHolidays: boolean; today?: Date;
  },
): Promise<FestivePlan> {
  const year = schoolYear(today)?.year ?? Number(saDay(today).slice(0, 4));
  const targetGrade = repeating ? grade : grade + 1;

  const [{ data: nextEnrolSubjects }, { data: mine }, { data: jobs }, { data: progress }] = await Promise.all([
    // Subjects already chosen for next year win over this year's.
    supabase.from('enrolment_subjects').select('subjects_catalog(id, name)').eq('student_id', studentId).eq('academic_year', year + 1),
    supabase.from('student_subjects').select('subject_id, subjects_catalog(id, name)').eq('student_id', studentId),
    supabase.from('analysis_jobs').select('term, academic_year, result, created_at').eq('student_id', studentId).eq('status', 'completed').eq('academic_year', year).order('created_at', { ascending: false }).limit(20),
    supabase.from('student_progress').select('percentage, attempts, topics(id, name, subject_id, grade_number)').eq('student_id', studentId),
  ]);
  const nameOf = (r: { subjects_catalog: unknown }) => r.subjects_catalog as { id: string; name: string } | null;
  const current = (mine || []).map(nameOf).filter(Boolean) as Array<{ id: string; name: string }>;
  const chosen = (nextEnrolSubjects || []).map(nameOf).filter(Boolean) as Array<{ id: string; name: string }>;
  const progressRows = (progress || []) as unknown as ProgressRow[];

  // Latest report of this school year: Term 4 (or final) first, then Term 3.
  const reports = (jobs || []) as Array<{ term: string | null; academic_year: number; result: { subjects?: ReportSubject[] } | null }>;
  const report = reports.find((j) => isTerm4Label(j.term)) ?? reports.find((j) => /^term\s*3$/i.test(String(j.term || '').trim())) ?? null;
  const reportSubjects = (report?.result?.subjects || []).map((s) => ({ name: String(s.normalized_subject_name || s.name || ''), percentage: typeof s.percentage === 'number' ? s.percentage : null, weak: Array.isArray(s.weak_topics) ? s.weak_topics.filter((t): t is string => typeof t === 'string' && t.trim() !== '') : [] })).filter((s) => s.name);
  const reportResult = festiveReportResult(report, reportSubjects);
  const passShown = reportResult === 'pass';

  // Gaps: report subjects under 50%, with the report's own weak topics or else the learner's weakest practised topics.
  const currentByName = carryOverSubjects(reportSubjects.map((s) => ({ id: s.name, name: s.name })), current);
  const gaps: PlanGap[] = reportSubjects.filter((s) => s.percentage !== null && s.percentage < GAP_MARK).map((s) => {
    const match = currentByName.matches.find((m) => m.from.name === s.name)?.to;
    const topics = s.weak.length ? s.weak.map((name) => ({ id: `report:${name}`, name })) : match ? weakestTopics(progressRows, match.id, WEAK_TOPICS_PER_SUBJECT) : [];
    return { subject: s.name, percentage: s.percentage, topics };
  });

  let subjects: PlanSubject[];
  if (repeating) {
    // Repeating: this grade's weakest practised topics per subject (none yet means practise first).
    subjects = current.map((s) => ({ subject: s.name, topics: weakestTopics(progressRows, s.id, 4) }));
  } else {
    const { data: gradeRow } = await supabase.from('grades').select('id').eq('grade_number', targetGrade).maybeSingle();
    const { data: catalogue } = gradeRow ? await supabase.from('subjects_catalog').select('id, name').eq('grade_id', gradeRow.id).eq('curriculum', 'CAPS') : { data: [] };
    const base = chosen.length ? chosen : current;
    const carried = carryOverSubjects(base, (catalogue || []) as Array<{ id: string; name: string }>);
    const ids = carried.matches.map((m) => m.to.id);
    const { data: topics } = ids.length
      ? await supabase.from('topics').select('id, name, subject_id, topic_number').in('subject_id', ids).eq('term_number', 1).order('topic_number', { ascending: true, nullsFirst: false }).order('name')
      : { data: [] };
    const bySubject = new Map<string, PlanTopic[]>();
    for (const t of (topics || []) as Array<{ id: string; name: string; subject_id: string }>) bySubject.set(t.subject_id, [...(bySubject.get(t.subject_id) || []), { id: t.id, name: t.name }]);
    subjects = base.map((s) => {
      const to = carried.matches.find((m) => m.from.id === s.id)?.to;
      return { subject: s.name, topics: to ? bySubject.get(to.id) || [] : [] };
    });
  }

  const days = holidayStudyDays({ holiday, today, publicHolidays: PUBLIC_HOLIDAYS, includePublicHolidays });
  return {
    grade, targetGrade, repeating, passShown, reportResult,
    report: report ? { term: String(report.term), academicYear: report.academic_year } : null,
    subjects, gaps,
    sessions: spreadSessions(festiveSessions(subjects, gaps), days),
    studyDays: days.length,
    includePublicHolidays,
    breakEnd: holiday.end_date,
  };
}
