import { NextRequest, NextResponse } from 'next/server';
import { claimableFilter, processAnalysisJob } from '@/lib/report-analysis-worker';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

export const runtime = 'nodejs';
export const maxDuration = 300;

async function handle(request: NextRequest) {
  const secret = process.env.ANALYSIS_WORKER_SECRET || process.env.CRON_SECRET;
  const supplied = request.headers.get('x-analysis-worker-secret') || request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!secret || supplied !== secret) return NextResponse.json({ success: false, error: 'UNAUTHORIZED' }, { status: 401 });

  const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
  const jobId = body?.jobId as string | undefined;

  if (jobId) {
    await processAnalysisJob(jobId);
    return NextResponse.json({ success: true, processed: jobId });
  }

  const supabase = getSupabaseAdmin();
  const { data: jobs, error } = await supabase
    .from('analysis_jobs')
    .select('id')
    .or(claimableFilter())
    .order('created_at', { ascending: true })
    .limit(5);

  if (error) return NextResponse.json({ success: false, error: 'JOB_RECOVERY_QUERY_FAILED' }, { status: 500 });
  for (const job of jobs || []) await processAnalysisJob(job.id);
  return NextResponse.json({ success: true, processed: (jobs || []).map(j => j.id) });
}

export const POST = handle;
// Vercel Cron sends GET with `Authorization: Bearer $CRON_SECRET`.
export const GET = handle;
