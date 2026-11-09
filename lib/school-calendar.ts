/**
 * South African public school calendar and Grade 12 assessment windows.
 *
 * Term dates and per-grade term rules used for labels. Assessment windows and per-paper exam
 * dates live in the database (assessment_windows, exam_timetable) and are served by
 * /api/exam-dates; TERMS mirrors public.school_terms for synchronous UI labels.
 *
 * Sources:
 * - 2026 NSC final exams: DBE 2026 NSC timetable (written papers 13 Oct – 26 Nov 2026).
 * - 2027 terms: DBE "Published 2027 School Calendar", Government Gazette 52178.
 */

export type Term = { year: number; term: 1 | 2 | 3 | 4; start: string; end: string };
// 2026 dates are the approximate public-school calendar; verify against the 2026 gazette when the DB table lands.
export const TERMS: Term[] = [
  { year: 2026, term: 4, start: '2026-10-06', end: '2026-12-09' },
  { year: 2027, term: 1, start: '2027-01-13', end: '2027-03-19' },
  { year: 2027, term: 2, start: '2027-04-06', end: '2027-06-25' },
  { year: 2027, term: 3, start: '2027-07-20', end: '2027-09-22' },
  { year: 2027, term: 4, start: '2027-10-05', end: '2027-12-08' },
];


const DAY = 86_400_000;
const toDate = (iso: string) => new Date(`${iso}T00:00:00`);
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export type TermPhase = 'teaching' | 'teaching_and_trials' | 'final_exams' | 'year_end_exams';

/**
 * What a term is for, per grade. Grade 12 finishes the curriculum in Term 3 (which also holds the
 * preparatory/trial exams); Term 4 is NSC final examinations only — no new content.
 */
export function gradeTermPhase(grade: number | null | undefined, term: number): { phase: TermPhase; label: string } {
  if (grade === 12) {
    if (term === 4) return { phase: 'final_exams', label: 'NSC final exams' };
    if (term === 3) return { phase: 'teaching_and_trials', label: 'Last teaching term · trial exams' };
    return { phase: 'teaching', label: 'Teaching term' };
  }
  if (term === 4) return { phase: 'year_end_exams', label: 'Revision and year-end exams' };
  return { phase: 'teaching', label: 'Teaching term' };
}

/** Terms in which new curriculum content is taught for a grade (Grade 12 ends in Term 3). */
export function curriculumTerms(grade: number | null | undefined): number[] {
  return grade === 12 ? [1, 2, 3] : [1, 2, 3, 4];
}

export function currentTerm(today = new Date()): (Term & { week: number; weeks: number }) | null {
  const t = startOfDay(today).getTime();
  const term = TERMS.find((x) => t >= toDate(x.start).getTime() && t <= toDate(x.end).getTime());
  if (!term) return null;
  const start = toDate(term.start).getTime();
  const end = toDate(term.end).getTime();
  return { ...term, week: Math.floor((t - start) / (7 * DAY)) + 1, weeks: Math.ceil((end - start + DAY) / (7 * DAY)) };
}

export function nextTerm(today = new Date()): Term | null {
  const t = startOfDay(today).getTime();
  return TERMS.find((x) => toDate(x.start).getTime() > t) ?? null;
}

export function formatRange(start: string, end: string) {
  const fmt = (iso: string) => toDate(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
  return `${fmt(start)} – ${fmt(end)} ${toDate(end).getFullYear()}`;
}
