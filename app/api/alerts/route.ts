import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { learnerContext } from '@/lib/exam-dates';
import { buildAlerts } from '@/lib/alerts';
import { loadEnrolmentYears } from '@/lib/enrolment-history';
import { matricStage } from '@/lib/school-calendar';
import { saWallClock } from '@/lib/sa-time';
import { closeStaleReportAlerts, loadReportPrompt, reportAlertDrafts } from '@/lib/report-prompt';
import { MIGRATION_MISSING, isMissingAlertKind, isMissingSchema, warnOnce } from '@/lib/schema-guard';

export const runtime = 'nodejs';

/** GET: refresh and return the learner's alerts (unread first). */
export async function GET() {
  try {
    const supabase = await getSupabaseServer();
    const learner = await learnerContext(supabase);
    if (!learner) return NextResponse.json({ error: 'Sign in to see alerts.' }, { status: 401 });

    const report = await loadReportPrompt(supabase, learner);
    await closeStaleReportAlerts(supabase, learner.studentId, report);
    // Report alerts go in their own batch so a failure there never drops exam alerts.
    // A matric who has finished school gets rewrite alerts but no alerts for next year's exams.
    const finished = matricStage(learner.grade, { today: saWallClock(), enrolments: await loadEnrolmentYears(supabase, learner.studentId) })?.stage === 'finished';
    for (const drafts of [await buildAlerts(supabase, learner, saWallClock(), { examAlerts: !finished }), reportAlertDrafts(report)]) {
      if (!drafts.length) continue;
      // Alerts are written by the server only; dedupe_key keeps each one unique per learner.
      const { error } = await getSupabaseAdmin().from('learner_alerts')
        .upsert(drafts.map((d) => ({ ...d, student_id: learner.studentId })), { onConflict: 'student_id,dedupe_key', ignoreDuplicates: true });
      // Before the migration the report_needed kind is rejected; exam alerts are in the other batch.
      if (isMissingAlertKind(error) || isMissingSchema(error)) warnOnce('alerts:report_needed', `alerts: ${MIGRATION_MISSING}; report alerts are off`);
      else if (error) console.error('alert insert failed', error);
    }

    const { data } = await supabase.from('learner_alerts')
      .select('id, kind, title, body, link, due_at, read_at, created_at')
      .eq('student_id', learner.studentId)
      .order('read_at', { ascending: true, nullsFirst: true })
      .order('due_at', { ascending: true })
      .limit(30);
    const alerts = data || [];
    return NextResponse.json({ alerts, unread: alerts.filter((a) => !a.read_at).length }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('alerts failed', error);
    return NextResponse.json({ error: 'Could not load alerts.' }, { status: 500 });
  }
}

/** PATCH { ids: string[] } or { all: true }: mark alerts read. */
export async function PATCH(request: NextRequest) {
  const supabase = await getSupabaseServer();
  const learner = await learnerContext(supabase);
  if (!learner) return NextResponse.json({ error: 'Sign in to see alerts.' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  let query = supabase.from('learner_alerts').update({ read_at: new Date().toISOString() }).eq('student_id', learner.studentId).is('read_at', null);
  if (!body.all) {
    const ids = Array.isArray(body.ids) ? body.ids.filter((x: unknown) => typeof x === 'string') : [];
    if (!ids.length) return NextResponse.json({ error: 'No alerts given.' }, { status: 400 });
    query = query.in('id', ids);
  }
  const { error } = await query;
  if (error) return NextResponse.json({ error: 'Could not update alerts.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
