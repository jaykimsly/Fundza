import type { SupabaseClient } from '@supabase/supabase-js';
import type { AlertDraft } from '@/lib/alerts';
import { ACADEMIC_YEARS, TERMS, formatShortDay } from '@/lib/school-calendar';
import { MIGRATION_MISSING, schemaState, warnOnce } from '@/lib/schema-guard';
import { saToday, saWallClock } from '@/lib/sa-time';
import { openReportAlertPrefix, reportPromptState, type Enrolment, type ReportPromptStateResult, type ReportSnooze, type ReportUpload } from '@/lib/school-progress';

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
    // The day in South Africa (servers run in UTC); snooze ends compare with the real instant.
    { schema, currentGrade: learner.grade, today: saWallClock(now), now, years: ACADEMIC_YEARS, terms: TERMS },
  );
}

/**
 * Alerts for a report prompt. The closing-day reminder for Term 4 is the Term 4 alert itself: the
 * prompt switches to Term 4 on closing day, so the alert appears that day (not before) and only once.
 * After a snooze runs out the alert is created again under a new key, so Fundza keeps asking.
 */
export function reportAlertDrafts({ prompt, expiredSnooze }: ReportPromptState, now = new Date()): AlertDraft[] {
  if (!prompt || prompt.snoozedUntil) return [];
  const provisional = prompt.verified ? '' : ' (dates provisional)';
  const key = `report:${prompt.academicYear}:t${prompt.term}`;
  const again = expiredSnooze ? `:after-${expiredSnooze.slice(0, 10)}` : '';
  if (prompt.term === 3) {
    return [{
      kind: 'report_needed', link: '/upload',
      title: 'Upload your Term 3 report',
      body: `Fundza uses it as your starting point until your Term 4 report comes on closing day, ${formatShortDay(prompt.closingDay)}${provisional}.`,
      due_at: now.toISOString(), dedupe_key: `${key}${again}`,
    }];
  }
  const closingDay = saToday(now) === prompt.closingDay;
  return [{
    kind: 'report_needed', link: '/upload',
    title: closingDay ? 'School closes today: upload your Term 4 report' : `Upload your ${prompt.academicYear} Term 4 report`,
    body: closingDay
      ? `Your school hands out the Grade ${prompt.grade} year-end report today. Add it to Fundza when you get it${provisional}.`
      : `Your Grade ${prompt.grade} year-end report shows Fundza where to start. Add it when you have it${provisional}.`,
    due_at: now.toISOString(), dedupe_key: `${key}${again}`,
  }];
}


/**
 * Mark out-of-date report alerts read: every unread report_needed alert except those for the report
 * asked for now (none while it is snoozed). Covers uploads, a Term 3 alert after closing day, a
 * snoozed prompt, and all report alerts once Term 1 is over. Runs with the learner's own client
 * (they may update read_at). Does nothing while the prompt is off (before the migration).
 */
export async function closeStaleReportAlerts(supabase: SupabaseClient, studentId: string, state: ReportPromptState) {
  if (!state.enabled) return;
  const keep = openReportAlertPrefix(state);
  let query = supabase.from('learner_alerts').update({ read_at: new Date().toISOString() })
    .eq('student_id', studentId).eq('kind', 'report_needed').is('read_at', null);
  if (keep) query = query.not('dedupe_key', 'like', `${keep}%`);
  const { error } = await query;
  if (error) console.error('closing report alerts failed', error);
}
