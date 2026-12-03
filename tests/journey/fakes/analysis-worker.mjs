// Stand-in for lib/report-analysis-worker.ts: the simulator completes report jobs itself with the
// persona's marks, so no AI provider is called.
export async function processAnalysisJobWithRetries() {}
export async function processAnalysisJob() {}
export async function processClaimableJobs() {}
export function claimableFilter() { return ''; }
