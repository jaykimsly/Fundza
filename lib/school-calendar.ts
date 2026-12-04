/**
 * South African public school calendar and Grade 12 assessment windows.
 *
 * Term dates and per-grade term rules used for labels. Assessment windows and per-paper exam
 * dates live in the database (assessment_windows, exam_timetable) and are served by
 * /api/exam-dates; TERMS mirrors public.school_terms for synchronous UI labels.
 *
 * ACADEMIC_YEARS, SCHOOL_HOLIDAYS and PUBLIC_HOLIDAYS mirror the tables of the same names, and
 * YEAR_END_WINDOWS mirrors the year_end / nsc_final rows of public.assessment_windows
 * (tests/school-year.test.mjs compares them with the migration seed rows).
 *
 * Sources:
 * - 2023 (end of year only): DBE 2023 School Calendar, Government Gazette 46061 (Notice 1911), amended
 *   for the 15 Dec 2023 public holiday; Term 1 uses the inland cluster dates and is unverified.
 * - 2024 calendar: DBE 2024 School Calendar for Public Schools, Government Gazette 47192 (Notice 2339).
 * - 2025 calendar: DBE 2025 Calendar for Public Schools, Government Gazette 47972 (Notice 2991).
 * - 2026 NSC final exams: DBE 2026 NSC timetable (written papers 13 Oct – 26 Nov 2026).
 * - 2026 calendar: DBE 2026 Calendar for Public Schools, Government Gazette 52177 (Notice 5901).
 * - 2027 calendar: DBE "Published 2027 School Calendar", Government Gazette 52178 (Notice 5902).
 * - Public holidays: Public Holidays Act 36 of 1994 (a Sunday holiday moves to the Monday).
 *
 * `today` is read from its local fields: browsers in South Africa, and on the server saWallClock()
 * (lib/sa-time.ts).
 */

export type Term = { year: number; term: 1 | 2 | 3 | 4; start: string; end: string };
export const TERMS: Term[] = [
  { year: 2023, term: 1, start: '2023-01-11', end: '2023-03-24' },
  { year: 2023, term: 2, start: '2023-04-12', end: '2023-06-23' },
  { year: 2023, term: 3, start: '2023-07-18', end: '2023-09-29' },
  { year: 2023, term: 4, start: '2023-10-10', end: '2023-12-12' },
  { year: 2024, term: 1, start: '2024-01-17', end: '2024-03-20' },
  { year: 2024, term: 2, start: '2024-04-03', end: '2024-06-14' },
  { year: 2024, term: 3, start: '2024-07-09', end: '2024-09-20' },
  { year: 2024, term: 4, start: '2024-10-01', end: '2024-12-11' },
  { year: 2025, term: 1, start: '2025-01-15', end: '2025-03-28' },
  { year: 2025, term: 2, start: '2025-04-08', end: '2025-06-27' },
  { year: 2025, term: 3, start: '2025-07-22', end: '2025-10-03' },
  { year: 2025, term: 4, start: '2025-10-13', end: '2025-12-10' },
  { year: 2026, term: 1, start: '2026-01-14', end: '2026-03-27' },
  { year: 2026, term: 2, start: '2026-04-08', end: '2026-06-26' },
  { year: 2026, term: 3, start: '2026-07-21', end: '2026-09-23' },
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

/**
 * The report term the uploader starts on when Fundza is not asking for one: the current term's, except
 * in Term 4 before its last day, when the newest report a learner has is Term 3's (the Term 4 report
 * comes on closing day). Outside a term, the final exam report.
 */
export function defaultUploadTerm(today = new Date()): string {
  const term = currentTerm(today);
  if (!term) return 'Final Exam';
  return term.term === 4 && isoDay(today) < term.end ? 'Term 3' : `Term ${term.term}`;
}

export function nextTerm(today = new Date()): Term | null {
  const t = startOfDay(today).getTime();
  return TERMS.find((x) => toDate(x.start).getTime() > t) ?? null;
}

/**
 * NSC results per exam year, oldest first (matricStage takes the first row whose re-marks are still
 * open). 2023-2025 are past and checked against official notices; 2026 is provisional until the DBE
 * confirms it: national announcement on 11 Jan 2027, individual results on 12 Jan, re-mark and
 * re-check applications until 25 Jan.
 * - 2023: DBE (exams end 6 Dec 2023; results 18 Jan 2024, learners 19 Jan); re-marks close 2 Feb
 *   2024 (WCED minute DEA 0012/2023).
 * - 2024: last paper 28 Nov 2024 (KZN MEC statement; Cabinet said 27 Nov, the later date is used);
 *   results 13 Jan 2025, learners 14 Jan; re-marks close 29 Jan 2025 (Vuk'uzenzele, DBE notice).
 * - 2025: DBE (last paper 27 Nov 2025; results 12 Jan 2026, learners 13 Jan; re-marks close 27 Jan 2026).
 */
export const NSC_RESULTS = [
  { examYear: 2023, lastPaper: '2023-12-06', announced: '2024-01-18', released: '2024-01-19', remarkClose: '2024-02-02', verified: true },
  { examYear: 2024, lastPaper: '2024-11-28', announced: '2025-01-13', released: '2025-01-14', remarkClose: '2025-01-29', verified: true },
  { examYear: 2025, lastPaper: '2025-11-27', announced: '2026-01-12', released: '2026-01-13', remarkClose: '2026-01-27', verified: true },
  { examYear: 2026, lastPaper: '2026-11-26', announced: '2027-01-11', released: '2027-01-12', remarkClose: '2027-01-25', verified: false },
];

export type MatricStage = {
  /** results_pending: papers written; results_out: until re-marks close; finished: after that, not back at school. */
  stage: 'results_pending' | 'results_out' | 'finished';
  examYear: number;
  released: string;
  remarkClose: string;
  daysToResults: number;
  verified: boolean;
};

/**
 * Where a Grade 12 who wrote the NSC stands: waiting for results after their papers, results out
 * until re-marks close, then finished. When the learner's enrolments are known, only one enrolled in
 * Grade 12 in the exam year wrote it (even if they signed up after the last paper), so a Grade 11 who
 * moves up in January does not get last year's results; without them, or for a backfilled row, an
 * account created after the last paper is taken to belong to next year's matrics;
 * and "finished" needs them (a Grade 12 enrolment in the exam year and none later, so a learner
 * repeating matric gets a normal Grade 12 year). Without enrolments (null, e.g. before migration
 * 20261203130000) the sign-up date alone decides and the stage ends when re-marks close.
 * `papersDone` lets a learner whose own last paper was earlier switch sooner.
 */
export function matricStage(
  grade: number | null | undefined,
  { today = new Date(), joinedAt, papersDone = false, enrolments = null }: {
    today?: Date; joinedAt?: string | null; papersDone?: boolean; enrolments?: Array<{ academic_year: number; grade: number; source?: string | null }> | null;
  } = {},
): MatricStage | null {
  if (grade !== 12) return null;
  const t = startOfDay(today).getTime();
  // Wrote that exam: a Grade 12 enrolment in its year decides when enrolments are known. Setup asks
  // a late sign-up which year the grade is for, so a learner who joined after the last paper and said
  // "the grade I'm finishing" wrote it. A backfilled row was set from the sign-up date alone, so for
  // it (and without enrolments) an account created after the last paper is next year's matric.
  const joinedAfter = (r: (typeof NSC_RESULTS)[number]) => !!joinedAt && new Date(joinedAt).getTime() >= toDate(r.lastPaper).getTime() + DAY;
  const wrote = (r: (typeof NSC_RESULTS)[number]) => {
    if (!enrolments) return !joinedAfter(r);
    const row = enrolments.find((e) => e.academic_year === r.examYear && e.grade === 12);
    return !!row && (row.source !== 'backfill' || !joinedAfter(r));
  };
  const stageOf = (stage: MatricStage['stage'], r: (typeof NSC_RESULTS)[number]): MatricStage => ({
    stage, examYear: r.examYear, released: r.released, remarkClose: r.remarkClose,
    daysToResults: Math.max(0, Math.ceil((toDate(r.released).getTime() - t) / DAY)), verified: r.verified,
  });

  const nsc = NSC_RESULTS.find((r) => t <= toDate(r.remarkClose).getTime());
  if (nsc && wrote(nsc) && (papersDone || t > toDate(nsc.lastPaper).getTime())) {
    return stageOf(t < toDate(nsc.released).getTime() ? 'results_pending' : 'results_out', nsc);
  }
  // After re-marks close: finished, unless enrolled again for a later year (repeating matric).
  if (!enrolments) return null;
  const done = [...NSC_RESULTS].sort((a, b) => b.examYear - a.examYear)
    .find((r) => t > toDate(r.remarkClose).getTime() && wrote(r));
  if (!done || enrolments.some((e) => e.academic_year > done.examYear)) return null;
  return stageOf('finished', done);
}

/** Exam papers as /api/exam-dates returns them (lib/exam-dates.ts ExamDates). */
type PapersForLearner = { term: { phase: string } | null; papers: Array<{ mine: boolean }>; subjectsKnown: boolean };

/**
 * Whether the learner still has papers to write: their own when their subjects are known, else any
 * paper for the grade. Papers are upcoming only, so this turns false after the last one.
 */
export function papersLeft(dates: Pick<PapersForLearner, 'papers' | 'subjectsKnown'> | null | undefined): boolean {
  if (!dates) return false;
  return dates.subjectsKnown ? dates.papers.some((p) => p.mine) : dates.papers.length > 0;
}

/**
 * In the NSC exam term with none of the learner's papers left, so they are waiting for results
 * (matricStage `papersDone`). The home page and the app bar both use this, so they agree.
 */
export function ownPapersDone(dates: PapersForLearner | null | undefined): boolean {
  return dates?.term?.phase === 'final_exams' && !papersLeft(dates);
}

export function formatDay(iso: string) {
  return toDate(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' });
}

/**
 * "9 Dec", or "Wed, 9 Dec" with the weekday. en-ZA pads the day to "09" when the month is short,
 * so the day number is added by hand.
 */
export function formatShortDay(iso: string, { weekday = false }: { weekday?: boolean } = {}) {
  const d = toDate(iso);
  const day = `${d.getDate()} ${d.toLocaleDateString('en-ZA', { month: 'short' })}`;
  return weekday ? `${d.toLocaleDateString('en-ZA', { weekday: 'short' })}, ${day}` : day;
}

export function formatRange(start: string, end: string) {
  return `${formatShortDay(start)} – ${formatShortDay(end)} ${toDate(end).getFullYear()}`;
}

/** School start and end for learners and educators (mirrors public.academic_years). */
export type AcademicYear = {
  year: number;
  learners_start: string;
  learners_end: string;
  educators_start: string;
  educators_end: string;
  verified: boolean;
};
export const ACADEMIC_YEARS: AcademicYear[] = [
  { year: 2023, learners_start: '2023-01-11', learners_end: '2023-12-12', educators_start: '2023-01-09', educators_end: '2023-12-14', verified: false },
  { year: 2024, learners_start: '2024-01-17', learners_end: '2024-12-11', educators_start: '2024-01-15', educators_end: '2024-12-13', verified: true },
  { year: 2025, learners_start: '2025-01-15', learners_end: '2025-12-10', educators_start: '2025-01-13', educators_end: '2025-12-12', verified: true },
  { year: 2026, learners_start: '2026-01-14', learners_end: '2026-12-09', educators_start: '2026-01-12', educators_end: '2026-12-11', verified: true },
  { year: 2027, learners_start: '2027-01-13', learners_end: '2027-12-08', educators_start: '2027-01-11', educators_end: '2027-12-10', verified: true },
];

/** DBE school holidays for learners (mirrors public.school_holidays). */
export type SchoolHoliday = {
  id: string;
  year: number;
  name: string;
  start_date: string;
  end_date: string;
  kind: 'term_break' | 'special';
  verified: boolean;
};
export const SCHOOL_HOLIDAYS: SchoolHoliday[] = [
  { id: '2023-year-end-break', year: 2023, name: 'Year-end school holidays', start_date: '2023-12-13', end_date: '2024-01-16', kind: 'term_break', verified: true },
  { id: '2024-term1-break', year: 2024, name: 'Term 1 school holidays', start_date: '2024-03-21', end_date: '2024-04-02', kind: 'term_break', verified: true },
  { id: '2024-term2-break', year: 2024, name: 'Mid-year school holidays', start_date: '2024-06-15', end_date: '2024-07-08', kind: 'term_break', verified: true },
  { id: '2024-term3-break', year: 2024, name: 'Term 3 school holidays', start_date: '2024-09-21', end_date: '2024-09-30', kind: 'term_break', verified: true },
  { id: '2024-year-end-break', year: 2024, name: 'Year-end school holidays', start_date: '2024-12-12', end_date: '2025-01-14', kind: 'term_break', verified: true },
  { id: '2025-term1-break', year: 2025, name: 'Term 1 school holidays', start_date: '2025-03-29', end_date: '2025-04-07', kind: 'term_break', verified: true },
  { id: '2025-special-04-29', year: 2025, name: 'Special school holiday', start_date: '2025-04-29', end_date: '2025-04-29', kind: 'special', verified: true },
  { id: '2025-special-04-30', year: 2025, name: 'Special school holiday', start_date: '2025-04-30', end_date: '2025-04-30', kind: 'special', verified: true },
  { id: '2025-special-05-02', year: 2025, name: 'Special school holiday', start_date: '2025-05-02', end_date: '2025-05-02', kind: 'special', verified: true },
  { id: '2025-term2-break', year: 2025, name: 'Mid-year school holidays', start_date: '2025-06-28', end_date: '2025-07-21', kind: 'term_break', verified: true },
  { id: '2025-term3-break', year: 2025, name: 'Term 3 school holidays', start_date: '2025-10-04', end_date: '2025-10-12', kind: 'term_break', verified: true },
  { id: '2025-year-end-break', year: 2025, name: 'Year-end school holidays', start_date: '2025-12-11', end_date: '2026-01-13', kind: 'term_break', verified: true },
  { id: '2026-term1-break', year: 2026, name: 'Term 1 school holidays', start_date: '2026-03-28', end_date: '2026-04-07', kind: 'term_break', verified: true },
  { id: '2026-special-06-15', year: 2026, name: 'Special school holiday', start_date: '2026-06-15', end_date: '2026-06-15', kind: 'special', verified: true },
  { id: '2026-term2-break', year: 2026, name: 'Mid-year school holidays', start_date: '2026-06-27', end_date: '2026-07-20', kind: 'term_break', verified: true },
  { id: '2026-term3-break', year: 2026, name: 'Term 3 school holidays', start_date: '2026-09-24', end_date: '2026-10-05', kind: 'term_break', verified: true },
  { id: '2026-year-end-break', year: 2026, name: 'Year-end school holidays', start_date: '2026-12-10', end_date: '2027-01-12', kind: 'term_break', verified: true },
  { id: '2027-term1-break', year: 2027, name: 'Term 1 school holidays', start_date: '2027-03-20', end_date: '2027-04-05', kind: 'term_break', verified: true },
  { id: '2027-special-04-26', year: 2027, name: 'Special school holiday', start_date: '2027-04-26', end_date: '2027-04-26', kind: 'special', verified: true },
  { id: '2027-term2-break', year: 2027, name: 'Mid-year school holidays', start_date: '2027-06-26', end_date: '2027-07-19', kind: 'term_break', verified: true },
  { id: '2027-term3-break', year: 2027, name: 'Term 3 school holidays', start_date: '2027-09-23', end_date: '2027-10-04', kind: 'term_break', verified: true },
  { id: '2027-year-end-break', year: 2027, name: 'Year-end school holidays', start_date: '2027-12-09', end_date: '2028-01-11', kind: 'term_break', verified: true },
];

/**
 * Public holidays (mirrors public.public_holidays). `observed_date` is the Monday when the holiday
 * falls on a Sunday (Public Holidays Act 36 of 1994), otherwise the date itself.
 */
export type PublicHoliday = { date: string; name: string; observed_date: string; verified: boolean };
export const PUBLIC_HOLIDAYS: PublicHoliday[] = [
  { date: '2023-12-15', name: 'Rugby World Cup public holiday', observed_date: '2023-12-15', verified: true },
  { date: '2023-12-16', name: 'Day of Reconciliation', observed_date: '2023-12-16', verified: true },
  { date: '2023-12-25', name: 'Christmas Day', observed_date: '2023-12-25', verified: true },
  { date: '2023-12-26', name: 'Day of Goodwill', observed_date: '2023-12-26', verified: true },
  { date: '2024-01-01', name: "New Year's Day", observed_date: '2024-01-01', verified: true },
  { date: '2024-03-21', name: 'Human Rights Day', observed_date: '2024-03-21', verified: true },
  { date: '2024-03-29', name: 'Good Friday', observed_date: '2024-03-29', verified: true },
  { date: '2024-04-01', name: 'Family Day', observed_date: '2024-04-01', verified: true },
  { date: '2024-04-27', name: 'Freedom Day', observed_date: '2024-04-27', verified: true },
  { date: '2024-05-01', name: "Workers' Day", observed_date: '2024-05-01', verified: true },
  { date: '2024-05-29', name: 'National and provincial elections', observed_date: '2024-05-29', verified: true },
  { date: '2024-06-16', name: 'Youth Day', observed_date: '2024-06-17', verified: true },
  { date: '2024-08-09', name: "National Women's Day", observed_date: '2024-08-09', verified: true },
  { date: '2024-09-24', name: 'Heritage Day', observed_date: '2024-09-24', verified: true },
  { date: '2024-12-16', name: 'Day of Reconciliation', observed_date: '2024-12-16', verified: true },
  { date: '2024-12-25', name: 'Christmas Day', observed_date: '2024-12-25', verified: true },
  { date: '2024-12-26', name: 'Day of Goodwill', observed_date: '2024-12-26', verified: true },
  { date: '2025-01-01', name: "New Year's Day", observed_date: '2025-01-01', verified: true },
  { date: '2025-03-21', name: 'Human Rights Day', observed_date: '2025-03-21', verified: true },
  { date: '2025-04-18', name: 'Good Friday', observed_date: '2025-04-18', verified: true },
  { date: '2025-04-21', name: 'Family Day', observed_date: '2025-04-21', verified: true },
  { date: '2025-04-27', name: 'Freedom Day', observed_date: '2025-04-28', verified: true },
  { date: '2025-05-01', name: "Workers' Day", observed_date: '2025-05-01', verified: true },
  { date: '2025-06-16', name: 'Youth Day', observed_date: '2025-06-16', verified: true },
  { date: '2025-08-09', name: "National Women's Day", observed_date: '2025-08-09', verified: true },
  { date: '2025-09-24', name: 'Heritage Day', observed_date: '2025-09-24', verified: true },
  { date: '2025-12-16', name: 'Day of Reconciliation', observed_date: '2025-12-16', verified: true },
  { date: '2025-12-25', name: 'Christmas Day', observed_date: '2025-12-25', verified: true },
  { date: '2025-12-26', name: 'Day of Goodwill', observed_date: '2025-12-26', verified: true },
  { date: '2026-01-01', name: "New Year's Day", observed_date: '2026-01-01', verified: true },
  { date: '2026-03-21', name: 'Human Rights Day', observed_date: '2026-03-21', verified: true },
  { date: '2026-04-03', name: 'Good Friday', observed_date: '2026-04-03', verified: true },
  { date: '2026-04-06', name: 'Family Day', observed_date: '2026-04-06', verified: true },
  { date: '2026-04-27', name: 'Freedom Day', observed_date: '2026-04-27', verified: true },
  { date: '2026-05-01', name: "Workers' Day", observed_date: '2026-05-01', verified: true },
  { date: '2026-06-16', name: 'Youth Day', observed_date: '2026-06-16', verified: true },
  { date: '2026-08-09', name: "National Women's Day", observed_date: '2026-08-10', verified: true },
  { date: '2026-09-24', name: 'Heritage Day', observed_date: '2026-09-24', verified: true },
  { date: '2026-11-04', name: 'Local government elections', observed_date: '2026-11-04', verified: true },
  { date: '2026-12-16', name: 'Day of Reconciliation', observed_date: '2026-12-16', verified: true },
  { date: '2026-12-25', name: 'Christmas Day', observed_date: '2026-12-25', verified: true },
  { date: '2026-12-26', name: 'Day of Goodwill', observed_date: '2026-12-26', verified: true },
  { date: '2027-01-01', name: "New Year's Day", observed_date: '2027-01-01', verified: true },
  { date: '2027-03-21', name: 'Human Rights Day', observed_date: '2027-03-22', verified: true },
  { date: '2027-03-26', name: 'Good Friday', observed_date: '2027-03-26', verified: true },
  { date: '2027-03-29', name: 'Family Day', observed_date: '2027-03-29', verified: true },
  { date: '2027-04-27', name: 'Freedom Day', observed_date: '2027-04-27', verified: true },
  { date: '2027-05-01', name: "Workers' Day", observed_date: '2027-05-01', verified: true },
  { date: '2027-06-16', name: 'Youth Day', observed_date: '2027-06-16', verified: true },
  { date: '2027-08-09', name: "National Women's Day", observed_date: '2027-08-09', verified: true },
  { date: '2027-09-24', name: 'Heritage Day', observed_date: '2027-09-24', verified: true },
  { date: '2027-12-16', name: 'Day of Reconciliation', observed_date: '2027-12-16', verified: true },
  { date: '2027-12-25', name: 'Christmas Day', observed_date: '2027-12-25', verified: true },
  { date: '2027-12-26', name: 'Day of Goodwill', observed_date: '2027-12-27', verified: true },
];

/** Year-end exam windows per grade (mirrors the year_end and nsc_final rows of public.assessment_windows). */
export type YearEndWindow = { id: string; kind: 'year_end' | 'nsc_final'; grades: number[]; start_date: string; end_date: string; verified: boolean };
export const YEAR_END_WINDOWS: YearEndWindow[] = [
  { id: 'year-end-2023', kind: 'year_end', grades: [10, 11], start_date: '2023-11-06', end_date: '2023-12-01', verified: false },
  { id: 'year-end-2024', kind: 'year_end', grades: [10, 11], start_date: '2024-11-04', end_date: '2024-11-29', verified: false },
  { id: 'year-end-2025', kind: 'year_end', grades: [10, 11], start_date: '2025-11-03', end_date: '2025-11-28', verified: false },
  { id: 'nsc-2026', kind: 'nsc_final', grades: [12], start_date: '2026-10-13', end_date: '2026-11-26', verified: true },
  { id: 'year-end-2026', kind: 'year_end', grades: [10, 11], start_date: '2026-11-02', end_date: '2026-11-27', verified: false },
  { id: 'year-end-2027', kind: 'year_end', grades: [10, 11], start_date: '2027-11-01', end_date: '2027-11-26', verified: false },
  { id: 'nsc-2027', kind: 'nsc_final', grades: [12], start_date: '2027-10-12', end_date: '2027-11-26', verified: false },
];

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const within = (t: number, start: string, end: string) => t >= toDate(start).getTime() && t <= toDate(end).getTime();

/**
 * The school year a day belongs to: the latest year that has started for learners. The year-end
 * holidays (into early January) belong to the year that just ended, so `day > learners_end` means
 * that year's school has closed. Null before the first seeded year.
 */
export function schoolYear(today = new Date()): AcademicYear | null {
  const t = startOfDay(today).getTime();
  return [...ACADEMIC_YEARS].reverse().find((y) => toDate(y.learners_start).getTime() <= t) ?? null;
}

export type HolidayOn =
  | { kind: 'public'; name: string; date: string; observed: boolean; verified: boolean }
  | ({ kind: 'special' | 'term_break' } & SchoolHoliday);

/**
 * The holiday on a day, if any: a public holiday (on its date or its observed Monday) first, then a
 * special school holiday, then a term break.
 */
export function holidayOn(today = new Date()): HolidayOn | null {
  const day = isoDay(today);
  const pub = PUBLIC_HOLIDAYS.find((h) => h.date === day || h.observed_date === day);
  if (pub) return { kind: 'public', name: pub.name, date: pub.date, observed: pub.date !== day, verified: pub.verified };
  const t = startOfDay(today).getTime();
  const school = SCHOOL_HOLIDAYS.filter((h) => within(t, h.start_date, h.end_date));
  return school.find((h) => h.kind === 'special') ?? school[0] ?? null;
}

/** The term break (between terms or over year end) a day falls in. */
export function currentBreak(today = new Date()): SchoolHoliday | null {
  const t = startOfDay(today).getTime();
  return SCHOOL_HOLIDAYS.find((h) => h.kind === 'term_break' && within(t, h.start_date, h.end_date)) ?? null;
}

/** The next term break that starts after a day. */
export function nextBreak(today = new Date()): SchoolHoliday | null {
  const t = startOfDay(today).getTime();
  return SCHOOL_HOLIDAYS
    .filter((h) => h.kind === 'term_break' && toDate(h.start_date).getTime() > t)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))[0] ?? null;
}

/**
 * The school year a sign-up belongs to: the current one, or the first seeded year when the day is
 * before it (same fallback as public.school_year_of).
 */
export function signUpSchoolYear(today = new Date()): AcademicYear | null {
  const t = startOfDay(today).getTime();
  return schoolYear(today) ?? [...ACADEMIC_YEARS].sort((a, b) => a.year - b.year).find((y) => toDate(y.learners_start).getTime() > t) ?? null;
}

/**
 * From the start of the current year's Term 4 until the next year starts, a grade given at sign-up or
 * in the profile may be the grade the learner is finishing or the one they start next year, so they
 * are asked which. Null when there is no choice. public.confirm_enrolment allows the same window.
 */
export function gradeYearChoice(today = new Date()): { current: AcademicYear; next: AcademicYear } | null {
  const current = schoolYear(today);
  const next = current && ACADEMIC_YEARS.find((y) => y.year === current.year + 1);
  if (!current || !next) return null;
  const term4 = TERMS.find((x) => x.year === current.year && x.term === 4);
  const from = term4 ? toDate(term4.start).getTime() : toDate(current.learners_end).getTime() + DAY;
  return startOfDay(today).getTime() >= from ? { current, next } : null;
}

/** True on a weekday when learners are at school: inside the school year and not a holiday of any kind. */
export function isSchoolDay(today = new Date()): boolean {
  const year = schoolYear(today);
  if (!year) return false;
  const d = startOfDay(today);
  if (d.getDay() === 0 || d.getDay() === 6) return false;
  if (d.getTime() > toDate(year.learners_end).getTime()) return false;
  return !holidayOn(today);
}

/**
 * True once the grade's year-end exams of the current school year are over (Grades 10-11: the
 * year_end window; Grade 12: the NSC finals), through the year-end holidays until the next school
 * year starts. `windows` defaults to the mirror; pass rows from /api/exam-dates to use live data.
 */
export function yearEndExamsDone(
  grade: number | null | undefined,
  today = new Date(),
  windows: Array<Pick<YearEndWindow, 'kind' | 'grades' | 'end_date'>> = YEAR_END_WINDOWS,
): boolean {
  return !!yearEndWindowDone(grade, today, windows);
}

/** The finished year-end window behind yearEndExamsDone(), so callers can tell whether its dates are verified. */
export function yearEndWindowDone<W extends Pick<YearEndWindow, 'kind' | 'grades' | 'end_date'> = YearEndWindow>(
  grade: number | null | undefined,
  today = new Date(),
  windows: W[] = YEAR_END_WINDOWS as unknown as W[],
): W | null {
  if (grade == null) return null;
  const year = schoolYear(today);
  if (!year) return null;
  const kind = grade === 12 ? 'nsc_final' : 'year_end';
  const t = startOfDay(today).getTime();
  return windows.find((w) => w.kind === kind && w.grades.includes(grade) && Number(w.end_date.slice(0, 4)) === year.year && t > toDate(w.end_date).getTime()) ?? null;
}

/** The term that starts the day after a break ends (Term 1 when the break runs into January). */
function termAfter(h: SchoolHoliday): { term: number; start: string } {
  const d = toDate(h.end_date);
  d.setDate(d.getDate() + 1);
  const start = isoDay(d);
  return { term: TERMS.find((x) => x.start === start)?.term ?? (d.getMonth() === 0 ? 1 : 0), start };
}

export type CalendarFacts = {
  /** The school year today belongs to (the year just ended during the year-end holidays). */
  academicYear: AcademicYear | null;
  /** The term break today falls in, or else the next one. */
  schoolBreak: (SchoolHoliday & { status: 'current' | 'next' }) | null;
  /** Public holidays observed from today over the next year. */
  publicHolidays: PublicHoliday[];
};

/** School year, current or next break, and upcoming public holidays (served by /api/exam-dates). */
export function calendarFacts(today = new Date()): CalendarFacts {
  const t = startOfDay(today).getTime();
  const current = currentBreak(today);
  const next = current ? null : nextBreak(today);
  return {
    academicYear: schoolYear(today),
    schoolBreak: current ? { ...current, status: 'current' } : next ? { ...next, status: 'next' } : null,
    publicHolidays: PUBLIC_HOLIDAYS.filter((h) => {
      const observed = toDate(h.observed_date).getTime();
      return observed >= t && observed < t + 366 * DAY;
    }),
  };
}

export type CalendarStatus = {
  kind: 'public_holiday' | 'special_holiday' | 'school_holidays' | 'exams_done';
  /** Short form for the app bar. */
  label: string;
  /** Longer form for the home page. */
  sentence: string;
  verified: boolean;
};

/**
 * What a day is when it is not a normal teaching day for the grade, or null to show the term and
 * week. Order: public holiday, special school holiday, term break, year-end exams done. Grade 12
 * matric stages (matricStage) take priority over this and are applied by the caller. A Grade 12 who
 * wrote the NSC always gets a matric stage after their papers, so "Year-end exams done" is never
 * shown to Grade 12: the only ones left are learners who did not write it (an account made after the
 * last paper, or next year's Grade 12), and they are treated as next year's matrics (B14).
 */
export function calendarStatus(grade: number | null | undefined, today = new Date()): CalendarStatus | null {
  const status = rawCalendarStatus(grade, today);
  // Dates not yet checked against a gazette are shown as provisional (decision 0039).
  return status && !status.verified ? { ...status, label: `${status.label} (provisional)`, sentence: `${status.sentence} (provisional)` } : status;
}

function rawCalendarStatus(grade: number | null | undefined, today: Date): CalendarStatus | null {
  const h = holidayOn(today);
  if (h?.kind === 'public') {
    const label = `${h.name}${h.observed ? ' (observed)' : ''} · public holiday`;
    return { kind: 'public_holiday', label, sentence: label, verified: h.verified };
  }
  if (h?.kind === 'special') return { kind: 'special_holiday', label: h.name, sentence: `${h.name} · no school today`, verified: h.verified };
  if (h?.kind === 'term_break') {
    const next = termAfter(h);
    const term = next.term ? `Term ${next.term}` : 'School';
    return {
      kind: 'school_holidays',
      label: `School holidays · ${term} starts ${formatShortDay(next.start)}`,
      sentence: `${h.name} until ${formatDay(h.end_date)} · ${term} starts ${formatDay(next.start)}`,
      verified: h.verified,
    };
  }
  const year = schoolYear(today);
  const ended = grade === 12 ? null : yearEndWindowDone(grade, today, YEAR_END_WINDOWS);
  if (year && ended && startOfDay(today).getTime() <= toDate(year.learners_end).getTime()) {
    return {
      kind: 'exams_done',
      label: `Year-end exams done · school closes ${formatShortDay(year.learners_end)}`,
      sentence: `Year-end exams done · school closes ${formatDay(year.learners_end)}`,
      // Provisional when either the school year or the exam window that ended is unverified.
      verified: year.verified && ended.verified,
    };
  }
  return null;
}
