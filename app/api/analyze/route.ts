import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { after } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { processAnalysisJobWithRetries } from '@/lib/report-analysis-worker';
import { ACADEMIC_YEARS, TERMS } from '@/lib/school-calendar';
import { reportAcademicYear } from '@/lib/school-progress';
import { saWallClock } from '@/lib/sa-time';
import { MIGRATION_MISSING, isMissingSchema, warnOnce, withSchemaFallback } from '@/lib/schema-guard';

export const runtime = 'nodejs';
export const maxDuration = 300;

const REPORT_BUCKET = 'report-documents';
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif']);

function fail(error: string, code: string, status: number) { return NextResponse.json({ success: false, error, code }, { status }); }

export async function POST(request: NextRequest) {
  try {
    const supabase = await getSupabaseServer();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return fail('Please sign in before analysing a report.', 'AUTH_REQUIRED', 401);
    let body: any;
    try { body = await request.json(); } catch { return fail('The report request could not be read.', 'INVALID_REQUEST', 400); }
    const { storagePath, mimeType, content, term, mode, studentId, fileName, academicYear, reportGrade } = body || {};
    if (!studentId) return fail('Your learner profile could not be identified.', 'INVALID_REQUEST', 400);
    const { data: student } = await supabase.from('students').select('id,auth_user_id,grade').eq('id', studentId).maybeSingle();
    if (!student || student.auth_user_id !== user.id) return fail('This report does not belong to the signed-in learner.', 'ACCESS_DENIED', 403);

    // The school year and grade a report belongs to: a Term 4 report uploaded in January is last
    // year's, under the grade the learner was in then (decision 0039). The uploader may name the year
    // it asked for; only this year or last year are accepted.
    const defaultYear = reportAcademicYear(term, saWallClock(), ACADEMIC_YEARS, TERMS);
    const reportYear = [defaultYear, defaultYear - 1].includes(Number(academicYear)) ? Number(academicYear) : defaultYear;
    const { data: enrolment, error: enrolmentError } = await supabase.from('enrolments').select('grade').eq('student_id', studentId).eq('academic_year', reportYear).maybeSingle();
    const askedGrade = Number(reportGrade);
    // Before the enrolments migration there is no grade history: use the current grade.
    if (isMissingSchema(enrolmentError)) warnOnce('analyze:enrolments', `analyze: ${MIGRATION_MISSING}; filing reports under the current grade`);
    const gradeThen: number | null = isMissingSchema(enrolmentError)
      ? student.grade ?? null
      : enrolment?.grade ?? ([10, 11, 12].includes(askedGrade) ? askedGrade : student.grade ?? null);

    let fingerprint = '';
    if (mode === 'text') {
      const safeContent = String(content || '').trim();
      if (!safeContent) return fail('The report did not contain readable text.', 'DOCUMENT_CONTENT_MISSING', 400);
      if (safeContent.length > 100000) return fail('The pasted report is too long.', 'DOCUMENT_TOO_LARGE', 413);
      fingerprint = crypto.createHash('sha256').update(safeContent).digest('hex');
    } else {
      if (!storagePath || !ALLOWED_MIME_TYPES.has(String(mimeType || ''))) return fail('The uploaded report is missing or has an unsupported file type.', 'INVALID_FILE', 400);
      if (!String(storagePath).startsWith(`${user.id}/`)) return fail('The uploaded report could not be verified for this learner.', 'ACCESS_DENIED', 403);
      const { data: blob, error } = await supabase.storage.from(REPORT_BUCKET).download(storagePath);
      if (error || !blob) return fail('The uploaded report could not be retrieved. Please upload it again.', 'STORAGE_DOWNLOAD_FAILED', 502);
      if (blob.size > MAX_FILE_SIZE) return fail('The report is too large. The maximum supported size is 10MB.', 'FILE_TOO_LARGE', 413);
      fingerprint = crypto.createHash('sha256').update(Buffer.from(await blob.arrayBuffer())).digest('hex');
    }

    const admin = getSupabaseAdmin();
    const { data: duplicate } = await admin.from('documents')
      .select('id,file_name,original_filename,display_name,document_type,academic_year,assessment_term,assessment_name,created_at,visibility,grade_id,subject_id')
      .eq('uploaded_by', user.id)
      .eq('fingerprint', fingerprint)
      .limit(1)
      .maybeSingle();
    if (duplicate) {
      if (mode !== 'text' && storagePath) await supabase.storage.from(REPORT_BUCKET).remove([storagePath]);
      return NextResponse.json({ success: true, duplicate: true, existing: duplicate, message: 'This report or assessment already exists in your Fundza records.' });
    }

    let documentId: string | null = null;
    if (mode !== 'text') {
      const { data: gradeRow } = await admin.from('grades').select('id').eq('grade_number', gradeThen).maybeSingle();
      const { data: document, error: documentError } = await admin.from('documents').insert({
        student_id: studentId,
        uploaded_by: user.id,
        file_name: fileName || 'uploaded-report',
        original_filename: fileName || 'uploaded-report',
        display_name: fileName || 'Uploaded report',
        file_url: storagePath,
        storage_path: storagePath,
        file_type: 'report',
        document_type: 'report',
        academic_year: reportYear,
        assessment_term: term || null,
        assessment_name: fileName || null,
        fingerprint,
        visibility: 'private',
        grade_id: gradeRow?.id || null,
      }).select('id').single();
      if (documentError || !document) {
        await supabase.storage.from(REPORT_BUCKET).remove([storagePath]);
        return fail('The report was stored but its academic record could not be created.', 'DOCUMENT_RECORD_FAILED', 500);
      }
      documentId = document.id;
    }

    const id = crypto.randomUUID();
    const idempotencyKey = `${user.id}:${studentId}:${storagePath || `text:${fingerprint}`}`;
    const { data: existing } = await supabase.from('analysis_jobs').select('id,status,result,error_code,error_message,file_name,term,created_at,updated_at').eq('idempotency_key', idempotencyKey).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (existing) {
      if (['queued','processing','extracting','validating','retrying','completed'].includes(existing.status)) return NextResponse.json({ success: true, queued: false, job: existing });
      if (existing.status === 'failed') {
        const { data: retried, error: retryError } = await supabase.from('analysis_jobs').update({ status:'queued', result:null, error_code:null, error_message:null, attempt_count:0, next_retry_at:null, started_at:null, heartbeat_at:null, completed_at:null, file_name:fileName || existing.file_name || 'uploaded-report', term:term || existing.term || null }).eq('id', existing.id).eq('status', 'failed').select('id,status,result,error_code,error_message,file_name,term,created_at,updated_at').maybeSingle();
        if (retryError || !retried) return fail('The failed report could not be queued for retry.', 'JOB_RETRY_FAILED', 500);
        after(async () => { try { await processAnalysisJobWithRetries(retried.id); } catch (error) { console.error('Background report retry failed:', error); } });
        return NextResponse.json({ success:true, queued:true, retried:true, job:retried }, { status:202 });
      }
    }
    const jobRow: Record<string, unknown> = { id, student_id: studentId, user_id: user.id, status:'queued', file_name:fileName || 'uploaded-report', term:term || null, storage_path:storagePath || null, mime_type:mimeType || null, mode:mode || 'file', source_text:mode === 'text' ? String(content || '') : null, attempt_count:0, max_attempts:3, idempotency_key:idempotencyKey, document_id:documentId };
    // academic_year and report_grade arrive with migration 20261203130000; without it the job is queued without them.
    const { data: job, error: insertError } = await withSchemaFallback((withNew) => supabase.from('analysis_jobs')
      .insert(withNew ? { ...jobRow, academic_year:reportYear, report_grade:gradeThen } : jobRow)
      .select('id,status,file_name,term,created_at,updated_at').single(), { label: 'analyze: analysis_jobs' });
    if (insertError || !job) { console.error('Analysis job creation failed:', insertError); return fail('The report could not be queued for analysis.', 'JOB_CREATE_FAILED', 500); }
    after(async () => { try { await processAnalysisJobWithRetries(job.id); } catch (error) { console.error('Background report analysis failed:', error); } });
    return NextResponse.json({ success:true, queued:true, job }, { status:202 });
  } catch (err) { console.error('Analyze queue error:', err); return fail('The report could not be queued for analysis. Please try again.', 'QUEUE_ERROR', 500); }
}
