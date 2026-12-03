import type { SupabaseClient } from '@supabase/supabase-js';
import type { AlertDraft } from '@/lib/alerts';
import { ACADEMIC_YEARS, TERMS, formatShortDay } from '@/lib/school-calendar';
import { reportPrompt, type Enrolment, type ReportPrompt, type ReportSnooze } from '@/lib/school-progress';

export type ReportPromptState = {
  prompt: ReportPrompt | null;
  /** Report periods (year and term) already uploaded among the ones Fundza asks for. */
  uploaded: Array<{ academicYear: number; term: number }>;
  /** The last snooze of the current prompt that has run out, if any (so alerts can ask again). */
  expiredSnooze: string | null;
};

/** The learner's report prompt today, read with their own (RLS-limited) client. */
export async function loadReportPrompt(supabase: SupabaseClient, learner: { studentId: string; grade: number | null }, now = new Date()): Promise<ReportPromptState> {
  const [{ data: enrolments, error: enrolError }, { data: jobs }, { data: snoozes }] = await Promise.all([
    supabase.from('enrolments').select('academic_year, grade, passed, confirmed_at').eq('student_id', learner.studentId),
    supabase.from('analysis_jobs').select('term, academic_year, created_at, status').eq('student_id', learner.studentId).neq('status', 'failed').order('created_at', { ascending: false }).limit(100),
    supabase.from('report_prompt_snoozes').select('academic_year, term, snoozed_until').eq('student_id', learner.studentId),
  ]);
  // Without enrolments the grade of last year is unknown, so ask nothing rather than guess.
  if (enrolError) return { prompt: null, uploaded: [], expiredSnooze: null };
  const uploads = (jobs || []).map((j) => ({ term: j.term as string | null, academic_year: j.academic_year as number | null, created_at: j.created_at as string | null }));
  const input = { currentGrade: learner.grade, enrolments: (enrolments || []) as Enrolment[], snoozes: (snoozes || []) as ReportSnooze[], today: now, years: ACADEMIC_YEARS, terms: TERMS };
  const prompt = reportPrompt({ ...input, uploads });
  // What would be asked if nothing were uploaded tells which uploaded periods to stop alerting about.
  const unfiltered = prompt ?? reportPrompt({ ...input, uploads: [] });
  const uploaded = !prompt && unfiltered ? [{ academicYear: unfiltered.academicYear, term: unfiltered.term }] : [];
  const expired = prompt && !prompt.snoozedUntil
    ? (snoozes || []).filter((s) => s.academic_year === prompt.academicYear && s.term === prompt.term).map((s) => s.snoozed_until as string)[0] ?? null
    : null;
  return { prompt, uploaded, expiredSnooze: expired };
}

/**
 * Alerts for a report prompt. Term 3 (Term 4 before closing day) also gets a closing-day reminder for
 * Term 4. After a snooze runs out the alert is created again under a new key, so Fundza keeps asking.
 */
export function reportAlertDrafts({ prompt, expiredSnooze }: ReportPromptState, now = new Date()): AlertDraft[] {
  if (!prompt || prompt.snoozedUntil) return [];
  const provisional = prompt.verified ? '' : ' (dates provisional)';
  const key = `report:${prompt.academicYear}:t${prompt.term}`;
  const again = expiredSnooze ? `:after-${expiredSnooze.slice(0, 10)}` : '';
  if (prompt.term === 3) {
    return [
      {
        kind: 'report_needed', link: '/upload',
        title: 'Upload your Term 3 report',
        body: `Fundza uses it as your starting point until your Term 4 report comes. School closes on ${formatShortDay(prompt.closingDay)}${provisional}.`,
        due_at: now.toISOString(), dedupe_key: `${key}${again}`,
      },
      {
        kind: 'report_needed', link: '/upload',
        title: `Upload your Term 4 report on ${formatShortDay(prompt.closingDay)}`,
        body: `Your school hands out the Grade ${prompt.grade} year-end report on closing day. Add it to Fundza when you get it${provisional}.`,
        due_at: `${prompt.closingDay}T08:00:00+02:00`, dedupe_key: `report:${prompt.academicYear}:t4:reminder`,
      },
    ];
  }
  return [{
    kind: 'report_needed', link: '/upload',
    title: `Upload your ${prompt.academicYear} Term 4 report`,
    body: `Your Grade ${prompt.grade} year-end report shows Fundza where to start. Add it when you have it.`,
    due_at: now.toISOString(), dedupe_key: `${key}${again}`,
  }];
}

/** Mark unread report alerts read once that report is uploaded (the learner's own client may update read_at). */
export async function closeUploadedReportAlerts(supabase: SupabaseClient, studentId: string, uploaded: ReportPromptState['uploaded']) {
  for (const u of uploaded) {
    await supabase.from('learner_alerts').update({ read_at: new Date().toISOString() })
      .eq('student_id', studentId).eq('kind', 'report_needed').is('read_at', null)
      .like('dedupe_key', `report:${u.academicYear}:t${u.term}%`);
  }
}
