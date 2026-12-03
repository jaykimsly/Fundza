import { handleSchedule } from '@vercel/schedules';
import { processClaimableJobs } from '@/lib/report-analysis-worker';

export const runtime = 'nodejs';
export const maxDuration = 300;

// Private: only Vercel's scheduler can invoke this function (the `schedule/v1beta` trigger in
// vercel.json), so it needs no secret. It picks up report analyses whose after() run never finished.
export const POST = handleSchedule(async (metadata) => {
  const processed = await processClaimableJobs();
  if (processed.length) console.log(`[analysis-recovery] ${metadata.executionId}: processed ${processed.join(', ')}`);
});
