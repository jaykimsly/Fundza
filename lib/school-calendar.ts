/**
 * South African public school calendar and Grade 12 assessment windows.
 *
 * Interim, code-held copy of the calendar described in docs/fundza-v2/architecture.md §3.3.
 * It moves to the `academic_years` / `terms` / `assessment_windows` tables in build step 1;
 * until then every entry carries its source so it can be checked.
 *
 * Sources:
 * - 2026 NSC final exams: DBE 2026 NSC timetable (written papers 13 Oct – 26 Nov 2026).
 * - 2027 terms: DBE "Published 2027 School Calendar", Government Gazette 52178.
 */

export type Term = { year: number; term: 1 | 2 | 3 | 4; start: string; end: string };
export type AssessmentWindow = {
  id: string;
  name: string;
  /** Short label for compact UI. */
  short: string;
  grades: number[];
  start: string;
  end: string;
  source: string;
};

// 2026 dates are the approximate public-school calendar; verify against the 2026 gazette when the DB table lands.
export const TERMS: Term[] = [
  { year: 2026, term: 4, start: '2026-10-06', end: '2026-12-09' },
  { year: 2027, term: 1, start: '2027-01-13', end: '2027-03-19' },
  { year: 2027, term: 2, start: '2027-04-06', end: '2027-06-25' },
  { year: 2027, term: 3, start: '2027-07-20', end: '2027-09-22' },
  { year: 2027, term: 4, start: '2027-10-05', end: '2027-12-08' },
];

export const ASSESSMENT_WINDOWS: AssessmentWindow[] = [
  { id: 'nsc-2026', name: 'NSC final examinations 2026', short: 'NSC finals', grades: [12], start: '2026-10-13', end: '2026-11-26', source: 'DBE 2026 NSC timetable' },
  { id: 'gr10-11-finals-2026', name: 'End-of-year school exams 2026', short: 'Year-end exams', grades: [10, 11], start: '2026-11-02', end: '2026-11-27', source: 'Typical Term 4 programme of assessment (confirm with your school)' },
  { id: 't1-tests-2027', name: 'Term 1 tests 2027', short: 'Term 1 tests', grades: [10, 11, 12], start: '2027-02-15', end: '2027-03-19', source: 'Term 1 programme of assessment (dates set by schools)' },
  { id: 'june-2027', name: 'June examinations 2027', short: 'June exams', grades: [10, 11, 12], start: '2027-05-24', end: '2027-06-25', source: 'Term 2 programme of assessment (dates set by province/school)' },
  { id: 'prelims-2027', name: 'Preparatory (trial) examinations 2027', short: 'Trials', grades: [12], start: '2027-08-23', end: '2027-09-17', source: 'Provincial preparatory exam timetable (published mid-year)' },
  { id: 'nsc-2027', name: 'NSC final examinations 2027', short: 'NSC finals', grades: [12], start: '2027-10-12', end: '2027-11-26', source: 'Expected Oct–Nov window; DBE publishes the timetable during 2027' },
];

const DAY = 86_400_000;
const toDate = (iso: string) => new Date(`${iso}T00:00:00`);
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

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

export type UpcomingAssessment = AssessmentWindow & { status: 'live' | 'upcoming'; days: number };

/** Assessment windows for a grade that are under way or still ahead, soonest first. */
export function upcomingAssessments(grade: number | null | undefined, today = new Date(), limit = 4): UpcomingAssessment[] {
  const t = startOfDay(today).getTime();
  return ASSESSMENT_WINDOWS
    .filter((w) => !grade || w.grades.includes(grade))
    .filter((w) => toDate(w.end).getTime() >= t)
    .map((w) => {
      const start = toDate(w.start).getTime();
      const live = start <= t;
      return { ...w, status: live ? 'live' as const : 'upcoming' as const, days: live ? Math.ceil((toDate(w.end).getTime() - t) / DAY) : Math.ceil((start - t) / DAY) };
    })
    .sort((a, b) => toDate(a.start).getTime() - toDate(b.start).getTime())
    .slice(0, limit);
}

export function formatRange(start: string, end: string) {
  const fmt = (iso: string) => toDate(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
  return `${fmt(start)} – ${fmt(end)} ${toDate(end).getFullYear()}`;
}
