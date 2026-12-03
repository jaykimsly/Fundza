import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase-server';
import { getExamDates, learnerContext } from '@/lib/exam-dates';

export const runtime = 'nodejs';

/**
 * GET /api/exam-dates?grade=12&province=Mpumalanga&district=Ehlanzeni
 * Public: exam windows and per-paper dates for a grade, province and district (national rows always
 * included). For a signed-in learner, missing parameters default to their profile and their own
 * subjects' papers are flagged with `mine: true`. Also returns the current academic year (learner and
 * educator start/end), the current or next school holiday break, and upcoming public holidays.
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await getSupabaseServer();
    const params = request.nextUrl.searchParams;
    const learner = await learnerContext(supabase);
    const gradeParam = Number(params.get('grade'));
    const grade = Number.isInteger(gradeParam) && gradeParam >= 10 && gradeParam <= 12 ? gradeParam : learner?.grade ?? null;
    const province = params.get('province')?.trim() || learner?.province || null;
    const district = params.get('district')?.trim() || learner?.district || null;
    const data = await getExamDates(supabase, { grade, province, district, subjects: learner?.subjects.map((s) => s.name) });
    return NextResponse.json(data, { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (error) {
    console.error('exam-dates failed', error);
    return NextResponse.json({ error: 'Could not load exam dates.' }, { status: 500 });
  }
}
