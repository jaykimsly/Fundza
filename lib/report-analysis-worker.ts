import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { reportExtractionSchema } from '@/lib/ai';
import { generateGeminiJson, generateGeminiMultimodalJson, isGeminiReportConfigured } from '@/lib/report-ai';
import { resolveSubject } from '@/lib/knowledge';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

const REPORT_BUCKET = 'report-documents';
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_ATTEMPTS = 3;
const RETRYABLE_CODES = new Set(['AI_TIMEOUT', 'AI_RATE_LIMIT', 'AI_UNAVAILABLE']);
const PENDING_STATES = ['queued', 'retrying'];
const IN_FLIGHT_STATES = ['processing', 'extracting', 'validating'];
// Longer than the 300s function limit, so a live run is never claimed twice.
const IN_FLIGHT_STALE_MS = 6 * 60_000;

/** Filter for jobs that may be (re)claimed now: due queued/retrying jobs, or in-flight jobs whose run died. */
export function claimableFilter(nowMs = Date.now()) {
  const now = new Date(nowMs).toISOString();
  const stale = new Date(nowMs - IN_FLIGHT_STALE_MS).toISOString();
  return `and(status.in.(${PENDING_STATES.join(',')}),or(next_retry_at.is.null,next_retry_at.lte.${now})),and(status.in.(${IN_FLIGHT_STATES.join(',')}),or(heartbeat_at.is.null,heartbeat_at.lt.${stale}))`;
}
type ErrorLike = { status?: number; message?: string; code?: string };
type ExtractionRow = { subject_original?: unknown; mark?: unknown; mark_type?: unknown; mark_denominator?: unknown; level?: unknown; source_text?: unknown; confidence?: unknown };
type ValidatedRow = { subject_original: string; mark: number | null; mark_type: string; mark_denominator: number | null; level: string | null; source_text: string | null; confidence: number };
function asErrorLike(err: unknown): ErrorLike { return typeof err === 'object' && err !== null ? err as ErrorLike : {}; }
function classifyError(err: unknown) { const e = asErrorLike(err); const raw = `${e.status ?? ''} ${e.message ?? ''}`.toLowerCase(); if (raw.includes('timeout') || raw.includes('deadline')) return 'AI_TIMEOUT'; if (raw.includes('quota') || raw.includes('rate') || raw.includes('429')) return 'AI_RATE_LIMIT'; if (raw.includes('401') || raw.includes('403') || raw.includes('api key') || raw.includes('unauthorized')) return 'AI_AUTH_ERROR'; if (raw.includes('503') || raw.includes('unavailable') || raw.includes('high demand') || raw.includes('overloaded')) return 'AI_UNAVAILABLE'; if (raw.includes('invalid json') || raw.includes('unexpected token') || raw.includes('empty response')) return 'AI_INVALID_RESPONSE'; return e.code || 'MODEL_ERROR'; }
function publicError(code: string) { switch (code) { case 'AI_TIMEOUT': return 'The AI report reader took too long to read the document.'; case 'AI_RATE_LIMIT': return 'The AI service is busy. Your report is being retried automatically.'; case 'AI_UNAVAILABLE': return 'The AI service is temporarily unavailable. Your report is being retried automatically.'; case 'AI_AUTH_ERROR': return 'The AI report reader could not connect to its AI service.'; case 'DOCUMENT_CONTENT_MISSING': return 'No readable report content was found.'; case 'NO_SUBJECT_MARKS': return 'The report was received, but no subject marks could be reliably extracted.'; case 'STORAGE_DOWNLOAD_FAILED': return 'The uploaded report could not be retrieved. Please upload it again.'; case 'FILE_TOO_LARGE': return 'The report is too large. The maximum supported size is 10MB.'; default: return 'The report could not be reliably read. Please upload a clearer report image or PDF.'; } }
function backoffMs(attempt: number) { return Math.min(60000, 5000 * Math.pow(2, Math.max(0, attempt - 1))); }
async function setJob(jobId: string, patch: Record<string, unknown>) { await getSupabaseAdmin().from('analysis_jobs').update({ ...patch, heartbeat_at: new Date().toISOString() }).eq('id', jobId); }
async function claimJob(jobId: string) { const supabase = getSupabaseAdmin(); const { data } = await supabase.from('analysis_jobs').update({ status: 'processing', started_at: new Date().toISOString(), heartbeat_at: new Date().toISOString(), error_message: null, error_code: null, next_retry_at: null }).eq('id', jobId).or(claimableFilter()).select('id,student_id,user_id,storage_path,mime_type,mode,source_text,file_name,term,attempt_count,max_attempts,document_id').maybeSingle(); return data; }
function validateResults(input: unknown): ValidatedRow[] { const source = typeof input === 'object' && input !== null ? input as { results?: unknown } : {}; const rows: ExtractionRow[] = Array.isArray(source.results) ? source.results as ExtractionRow[] : []; return rows.map((row) => { const mark = typeof row.mark === 'number' && Number.isFinite(row.mark) ? row.mark : null; const denominator = typeof row.mark_denominator === 'number' && Number.isFinite(row.mark_denominator) ? row.mark_denominator : null; return { subject_original: String(row.subject_original ?? '').trim(), mark, mark_type: String(row.mark_type ?? 'unknown'), mark_denominator: denominator, level: row.level ? String(row.level) : null, source_text: row.source_text ? String(row.source_text) : null, confidence: Math.max(0, Math.min(1, Number(row.confidence) || 0)) }; }).filter((row) => row.subject_original.length > 0 && (row.mark === null || (row.mark >= 0 && row.mark <= Math.max(100, row.mark_denominator ?? 100)))); }
function percentageFor(row: ValidatedRow) { if (row.mark === null) return null; if (row.mark_type === 'percentage' || row.mark_type === 'mark_out_of_100') return row.mark; if (row.mark_type === 'mark_out_of_other' && row.mark_denominator && row.mark_denominator > 0) return Number(((row.mark / row.mark_denominator) * 100).toFixed(2)); return null; }
export async function processAnalysisJob(jobId: string) { if (!isGeminiReportConfigured()) { await setJob(jobId, { status: 'failed', error_code: 'NO_API_KEY', error_message: 'The AI report reader is not configured. GEMINI_API_KEY is required for report analysis.', completed_at: new Date().toISOString() }); return; } const job = await claimJob(jobId); if (!job) return; const supabase = getSupabaseAdmin(); const attempt = Number(job.attempt_count || 0) + 1; await setJob(jobId, { attempt_count: attempt, status: 'extracting' }); let tempFile: string | null = null; try { const prompt = `You are Fundza's South African school report OCR/extraction engine. Your ONLY primary task is to extract the learner's subject results. Do not summarise or recommend. Do not invent values.\n\nRULES:\n1. Find the table/list containing subjects and marks, percentages, levels or assessment results.\n2. Extract EVERY subject row you can read.\n3. Keep subject_original as printed, with only obvious OCR whitespace cleanup.\n4. Put the numeric result in mark. Percentage results use mark_type percentage. Other marks preserve mark_denominator.\n5. Never guess a missing or unclear mark.\n6. Absent or Not Assessed rows have null mark and the corresponding mark_type.\n7. confidence is 0 to 1 for the subject/mark pairing.\n8. source_text should contain the short visible row text supporting the extraction.\n9. Ignore class positions, totals, attendance, fees, conduct and unrelated numbers.\n10. If multiple assessment columns exist, use the final/overall/term result when clearly identified and describe the chosen column in source_text.\n11. Return verified rows even if other rows are unreadable, and add warnings.\n${job.term ? `Uploader selected ${job.term}; prefer the report's explicit term.` : ''}`; let extracted: unknown; if (job.mode === 'text') { const content = String(job.source_text || '').trim(); if (!content) throw Object.assign(new Error('Report text is missing'), { code: 'DOCUMENT_CONTENT_MISSING' }); extracted = await generateGeminiJson(`${prompt}\n\nREPORT TEXT:\n${content}`, reportExtractionSchema); } else { if (!job.storage_path || !job.mime_type) throw Object.assign(new Error('Report storage reference is missing'), { code: 'INVALID_FILE' }); if (!job.user_id || !String(job.storage_path).startsWith(`${job.user_id}/`)) throw Object.assign(new Error('Report storage path is outside the uploader folder'), { code: 'INVALID_FILE' }); const { data: blob, error } = await supabase.storage.from(REPORT_BUCKET).download(job.storage_path); if (error || !blob) throw Object.assign(new Error('Storage download failed'), { code: 'STORAGE_DOWNLOAD_FAILED' }); if (blob.size > MAX_FILE_SIZE) throw Object.assign(new Error('Report is too large'), { code: 'FILE_TOO_LARGE' }); tempFile = path.join('/tmp', `fundza-report-${crypto.randomUUID()}`); const bytes = Buffer.from(await blob.arrayBuffer()); await fs.writeFile(tempFile, bytes); extracted = await generateGeminiMultimodalJson(prompt, bytes.toString('base64'), job.mime_type, reportExtractionSchema); } const results = validateResults(extracted); if (!results.length) throw Object.assign(new Error('No subject marks found'), { code: 'NO_SUBJECT_MARKS' }); await setJob(jobId, { status: 'validating' }); const matchedResults: Array<ValidatedRow & Record<string, unknown>> = []; for (const result of results) { let match: { id?: string; code?: string; name?: string; confidence?: number } | null = null; try { match = await resolveSubject(result.subject_original); } catch (e) { console.warn('Subject matching failed', result.subject_original, e); } matchedResults.push({ ...result, name: result.subject_original, percentage: percentageFor(result), subject_id: match?.id ?? null, subject_code: match?.code ?? null, normalized_subject_name: match?.name ?? null, subject_match_confidence: match?.confidence ?? 0, comment: null, weak_topics: [], strong_topics: [] }); } const percentages = matchedResults.map((r) => r.percentage).filter((v): v is number => typeof v === 'number' && v >= 0 && v <= 100); const average = percentages.length ? Number((percentages.reduce((a, b) => a + b, 0) / percentages.length).toFixed(2)) : null; const extractedObject = typeof extracted === 'object' && extracted !== null ? extracted as { learner_name?: unknown; school_name?: unknown; grade?: unknown; term?: unknown; extraction_warnings?: unknown } : {}; const finalResult = { learner_name: extractedObject.learner_name ?? null, student_name: extractedObject.learner_name ?? null, school_name: extractedObject.school_name ?? null, grade: extractedObject.grade ?? null, term: extractedObject.term ?? job.term ?? null, subjects: matchedResults, results: matchedResults, overall_average: average, subjects_passed: null, subjects_failed: null, overall_summary: null, teacher_comments: [], overall_recommendations: [], extraction_warnings: Array.isArray(extractedObject.extraction_warnings) ? extractedObject.extraction_warnings : [], extracted_at: new Date().toISOString() }; await setJob(jobId, { status: 'completed', result: finalResult, error_message: null, error_code: null, completed_at: new Date().toISOString() }); } catch (err: unknown) { const code = classifyError(err); const retryable = RETRYABLE_CODES.has(code) && attempt < Math.min(Number(job.max_attempts || MAX_ATTEMPTS), MAX_ATTEMPTS); if (retryable) await setJob(jobId, { status: 'retrying', error_code: code, error_message: publicError(code), next_retry_at: new Date(Date.now() + backoffMs(attempt)).toISOString() }); else await setJob(jobId, { status: 'failed', error_code: code, error_message: publicError(code), completed_at: new Date().toISOString() }); } finally { if (tempFile) { try { await fs.unlink(tempFile); } catch {} } } }


const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs a job and, while it is in `retrying`, waits for its backoff and runs it
 * again within this invocation. There is no cron on the V2 deployment, so
 * nothing else would pick a retry up. Stops before `budgetMs` is spent.
 */
export async function processAnalysisJobWithRetries(jobId: string, budgetMs = 240_000) {
  const deadline = Date.now() + budgetMs;
  for (let round = 0; round < MAX_ATTEMPTS; round += 1) {
    await processAnalysisJob(jobId);
    const { data } = await getSupabaseAdmin().from('analysis_jobs').select('status,next_retry_at').eq('id', jobId).maybeSingle();
    if (data?.status !== 'retrying') return;
    const waitMs = Math.max(0, new Date(data.next_retry_at || 0).getTime() - Date.now());
    if (Date.now() + waitMs + 60_000 > deadline) return;
    await sleep(waitMs);
  }
}

/** Picks up to `limit` due or stalled jobs, oldest first, and processes them one by one. */
export async function processClaimableJobs(limit = 5) {
  const { data: jobs, error } = await getSupabaseAdmin()
    .from('analysis_jobs')
    .select('id')
    .or(claimableFilter())
    .order('created_at', { ascending: true })
    .limit(limit);
  if (error) throw Object.assign(new Error('Could not list claimable analysis jobs'), { code: 'JOB_RECOVERY_QUERY_FAILED', cause: error });
  for (const job of jobs || []) await processAnalysisJob(job.id);
  return (jobs || []).map((job) => job.id as string);
}
