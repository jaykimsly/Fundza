import { NextRequest, NextResponse } from 'next/server';
import { processAnalysisJob, processClaimableJobs } from '@/lib/report-analysis-worker';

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

  try {
    return NextResponse.json({ success: true, processed: await processClaimableJobs() });
  } catch (error) {
    if ((error as { code?: string }).code !== 'JOB_RECOVERY_QUERY_FAILED') throw error;
    return NextResponse.json({ success: false, error: 'JOB_RECOVERY_QUERY_FAILED' }, { status: 500 });
  }
}

export const POST = handle;
// Vercel Cron sends GET with `Authorization: Bearer $CRON_SECRET`.
export const GET = handle;
