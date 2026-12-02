import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase-server';
import { learnerContext } from '@/lib/exam-dates';

export const runtime = 'nodejs';
const REASONS = new Set(['failed', 'improve_mark', 'missed']);

/** GET: the learner's rewrites, their subjects, and rewrite (supplementary) windows still ahead. */
export async function GET() {
  const supabase = await getSupabaseServer();
  const learner = await learnerContext(supabase);
  if (!learner) return NextResponse.json({ error: 'Sign in to manage rewrites.' }, { status: 401 });
  const today = new Date().toISOString().slice(0, 10);
  const [{ data: rewrites }, { data: windows }] = await Promise.all([
    supabase.from('learner_rewrites').select('id, subject_id, window_id, reason, status, subjects_catalog(name), assessment_windows(name, start_date, end_date)').eq('student_id', learner.studentId).order('created_at'),
    supabase.from('assessment_windows').select('id, name, start_date, end_date, verified').eq('kind', 'supplementary').gte('end_date', today).order('start_date'),
  ]);
  return NextResponse.json({ rewrites: rewrites || [], windows: windows || [], subjects: learner.subjects });
}

/** POST { subjectId, windowId?, reason? }: mark a subject for rewrite. */
export async function POST(request: NextRequest) {
  const supabase = await getSupabaseServer();
  const learner = await learnerContext(supabase);
  if (!learner) return NextResponse.json({ error: 'Sign in to manage rewrites.' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const subjectId = typeof body.subjectId === 'string' ? body.subjectId : '';
  const reason = REASONS.has(body.reason) ? body.reason : 'failed';
  if (!learner.subjects.some((s) => s.id === subjectId)) return NextResponse.json({ error: 'Choose one of your subjects.' }, { status: 400 });

  let windowId = typeof body.windowId === 'string' ? body.windowId : '';
  if (!windowId) {
    const { data: next } = await supabase.from('assessment_windows').select('id').eq('kind', 'supplementary').gte('end_date', new Date().toISOString().slice(0, 10)).order('start_date').limit(1).maybeSingle();
    windowId = next?.id || '';
  }
  if (!windowId) return NextResponse.json({ error: 'No rewrite exam session is scheduled yet.' }, { status: 409 });

  const { data, error } = await supabase.from('learner_rewrites')
    .upsert({ student_id: learner.studentId, subject_id: subjectId, window_id: windowId, reason }, { onConflict: 'student_id,subject_id,window_id' })
    .select('id').single();
  if (error) { console.error('rewrite save failed', error); return NextResponse.json({ error: 'Could not save the rewrite.' }, { status: 500 }); }
  return NextResponse.json({ id: data.id }, { status: 201 });
}

/** DELETE ?id=<rewrite id> */
export async function DELETE(request: NextRequest) {
  const supabase = await getSupabaseServer();
  const learner = await learnerContext(supabase);
  if (!learner) return NextResponse.json({ error: 'Sign in to manage rewrites.' }, { status: 401 });
  const id = request.nextUrl.searchParams.get('id') || '';
  const { error } = await supabase.from('learner_rewrites').delete().eq('id', id).eq('student_id', learner.studentId);
  if (error) return NextResponse.json({ error: 'Could not remove the rewrite.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
