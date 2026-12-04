import type { SupabaseClient } from '@supabase/supabase-js';
import { getExamDates, matchesSubject } from '@/lib/exam-dates';
import { formatShortDay } from '@/lib/school-calendar';
import { saWallClock } from '@/lib/sa-time';

export type AlertDraft = { kind: 'exam_soon' | 'rewrite_exam' | 'rewrite_registration' | 'window_start' | 'report_needed'; title: string; body: string; link: string; due_at: string | null; dedupe_key: string };

const DAY = 86_400_000;
const fmtDate = (iso: string) => formatShortDay(iso, { weekday: true });
const daysUntil = (iso: string, now: Date) => Math.ceil((new Date(`${iso}T00:00:00`).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / DAY);
const when = (d: number) => (d <= 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`);

/**
 * Builds the alerts a learner should have right now. Pure apart from reads; the caller stores them
 * (deduplicated per learner by dedupe_key, so each alert is created once).
 */
export async function buildAlerts(
  supabase: SupabaseClient,
  learner: { studentId: string; grade: number | null; province: string | null; district: string | null; subjects: { id: string; name: string }[] },
  // The South African day and time (servers run in UTC); due dates below are written in +02:00.
  now = saWallClock(),
  // False for a matric who has finished school: no exam or window alerts, rewrite alerts only.
  { examAlerts = true }: { examAlerts?: boolean } = {},
): Promise<AlertDraft[]> {
  const drafts: AlertDraft[] = [];
  const dates = await getExamDates(supabase, { grade: learner.grade, province: learner.province, district: learner.district, subjects: learner.subjects.map((s) => s.name), today: now });

  const { data: rewrites } = await supabase
    .from('learner_rewrites')
    .select('id, subject_id, window_id, status, subjects_catalog(name), assessment_windows(name, start_date, end_date)')
    .eq('student_id', learner.studentId);

  for (const r of rewrites || []) {
    const subject = (r.subjects_catalog as unknown as { name: string } | null)?.name || 'your subject';
    const window = r.assessment_windows as unknown as { name: string; start_date: string; end_date: string } | null;
    if (!window) continue;
    const toStart = daysUntil(window.start_date, now);
    if (r.status === 'planned' && toStart <= 90 && toStart >= 0) {
      drafts.push({
        kind: 'rewrite_registration', link: '/profile',
        title: `Register to rewrite ${subject}`,
        body: `${window.name} starts ${fmtDate(window.start_date)}. Confirm your registration with your school or district office, then mark it as registered in Fundza.`,
        due_at: `${window.start_date}T00:00:00+02:00`, dedupe_key: `rewrite-reg:${r.id}`,
      });
    }
    for (const p of dates.papers) {
      if (p.window_id !== r.window_id && p.exam_type !== 'supplementary') continue;
      if (!matchesSubject(p.subject_name, [subject])) continue;
      const d = daysUntil(p.exam_date, now);
      if (d < 0 || d > 14) continue;
      drafts.push({
        kind: 'rewrite_exam', link: '/exams',
        title: `${subject} rewrite ${when(d)}`,
        body: `${p.subject_name} ${p.paper} on ${fmtDate(p.exam_date)} at ${p.start_time.slice(0, 5)} (${p.duration_minutes} min).`,
        due_at: `${p.exam_date}T${p.start_time}+02:00`, dedupe_key: `rewrite-paper:${p.id}`,
      });
    }
  }

  for (const p of examAlerts ? dates.papers.filter((x) => x.mine) : []) {
    const d = daysUntil(p.exam_date, now);
    if (d < 0 || d > 3) continue;
    drafts.push({
      kind: 'exam_soon', link: '/exams',
      title: `${p.subject_name} ${p.paper} ${when(d)}`,
      body: `${fmtDate(p.exam_date)} at ${p.start_time.slice(0, 5)}, ${p.duration_minutes} minutes. Do one past paper section today.`,
      due_at: `${p.exam_date}T${p.start_time}+02:00`, dedupe_key: `paper:${p.id}`,
    });
  }

  for (const w of examAlerts ? dates.windows : []) {
    if (w.status !== 'upcoming' || w.days > 14) continue;
    drafts.push({
      kind: 'window_start', link: '/exams',
      title: `${w.short_name} start ${when(w.days)}`,
      body: `${w.name} runs ${fmtDate(w.start_date)} – ${fmtDate(w.end_date)}.${w.verified ? '' : ' Dates are provisional until your school confirms them.'}`,
      due_at: `${w.start_date}T00:00:00+02:00`, dedupe_key: `window:${w.id}`,
    });
  }
  return drafts;
}
