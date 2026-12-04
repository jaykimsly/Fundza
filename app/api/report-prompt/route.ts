import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase-server';
import { learnerContext } from '@/lib/exam-dates';
import { closeStaleReportAlerts, loadReportPrompt } from '@/lib/report-prompt';
import { snoozeUntil } from '@/lib/school-progress';

export const runtime = 'nodejs';

/**
 * GET: the report Fundza is asking this learner for (Term 3 or Term 4), or null. `enabled` is false
 * until migration 20261203130000 is applied; the home page then hides the rollover, banner and plan.
 */
export async function GET() {
  const supabase = await getSupabaseServer();
  const learner = await learnerContext(supabase);
  if (!learner) return NextResponse.json({ error: 'Sign in to see your report prompt.' }, { status: 401 });
  const { prompt, enabled } = await loadReportPrompt(supabase, learner);
  return NextResponse.json({ prompt, enabled }, { headers: { 'Cache-Control': 'no-store' } });
}

/** POST { academicYear, term, reason? }: "I don't have it yet" hides the banner for 3 days. */
export async function POST(request: NextRequest) {
  const supabase = await getSupabaseServer();
  const learner = await learnerContext(supabase);
  if (!learner) return NextResponse.json({ error: 'Sign in to see your report prompt.' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const { prompt, enabled } = await loadReportPrompt(supabase, learner);
  if (!enabled) return NextResponse.json({ prompt: null, enabled });
  // Only the report currently being asked for can be snoozed.
  if (!prompt || prompt.academicYear !== Number(body.academicYear) || prompt.term !== Number(body.term)) {
    return NextResponse.json({ error: 'Fundza is not asking for that report.' }, { status: 400 });
  }
  const until = snoozeUntil();
  const reason = typeof body.reason === 'string' ? body.reason.slice(0, 200) : 'not_received';
  const { error } = await supabase.from('report_prompt_snoozes').upsert(
    { student_id: learner.studentId, academic_year: prompt.academicYear, term: prompt.term, snoozed_until: until.toISOString(), reason, updated_at: new Date().toISOString() },
    { onConflict: 'student_id,academic_year,term' },
  );
  if (error) return NextResponse.json({ error: 'Could not snooze the reminder.' }, { status: 500 });
  const snoozed = { ...prompt, snoozedUntil: until.toISOString() };
  // The banner hides, so its alert goes read too; a new one comes when the snooze ends.
  await closeStaleReportAlerts(supabase, learner.studentId, { enabled, prompt: snoozed, uploaded: [], expiredSnooze: null });
  return NextResponse.json({ prompt: snoozed });
}
