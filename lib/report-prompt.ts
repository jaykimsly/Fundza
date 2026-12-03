import type { SupabaseClient } from '@supabase/supabase-js';
import type { AlertDraft } from '@/lib/alerts';
import { ACADEMIC_YEARS, TERMS, formatShortDay } from '@/lib/school-calendar';
import { MIGRATION_MISSING, schemaState, warnOnce } from '@/lib/schema-guard';
import { reportPromptState, type Enrolment, type ReportPromptStateResult, type ReportSnooze, type ReportUpload } from '@/lib/school-progress';

export type ReportPromptState = ReportPromptStateResult;

/**
 * The learner's report prompt today, read with their own (RLS-limited) client. Before migration
 * 20261203130000 the reads fail with a missing table or column: the prompt is then disabled (no
 * banner, no alerts) and one server warning is logged.
 */
export async function loadReportPrompt(supabase: SupabaseClient, learner: { studentId: string; grade: number | null }, now = new Date()): Promise<ReportPromptState> {
  const [enrolments, jobs, snoozes] = await Promise.all([
    supabase.from('enrolments').select('academic_year, grade, passed, confirmed_at').eq('student_id', learner.studentId),
    supabase.from('analysis_jobs').select('term, academic_year, created_at, status').eq('student_id', learner.studentId).neq('status', 'failed').order('created_at', { ascending: false }).limit(100),
    supabase.from('report_prompt_snoozes').select('academic_year, term, snoozed_until').eq('student_id', learner.studentId),
  ]);
  const schema = schemaState([enrolments, jobs, snoozes]);
  if (schema === 'missing') warnOnce('report-prompt', `report prompt: ${MIGRATION_MISSING}; report prompts are off`);
  if (schema === 'error') console.error('report prompt reads failed', enrolments.error || jobs.error || snoozes.error);
  return reportPromptState(
    { enrolments: enrolments as { data: Enrolment[] | null }, jobs: jobs as { data: ReportUpload[] | null }, snoozes: snoozes as { data: ReportSnooze[] | null } },
    { schema, currentGrade: learner.grade, today: now, years: ACADEMIC_YEARS, terms: TERMS },
  );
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
