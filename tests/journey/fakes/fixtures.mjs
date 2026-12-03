/**
 * Seed rows for a persona's in-memory database.
 *
 * - academic_years and assessment_windows come from the app's mirrors / migration seeds (the same
 *   rows tests/school-year.test.mjs compares with the migrations).
 * - grades, subjects_catalog and topics are FIXTURES: the CAPS catalogue lives only in the production
 *   database, which this suite never reads. Each grade gets the same 12 subject names; Term 1 topics
 *   exist for most subjects, but not for History or Tourism (so "Topics coming soon" shows up).
 * - exam_timetable is a FIXTURE for the 2026 NSC (Grade 12), indicative dates inside the verified
 *   13 Oct – 26 Nov window: P3's own last paper is 20 Nov, P1's and E2's is 26 Nov.
 */
import { ACADEMIC_YEARS, TERMS, YEAR_END_WINDOWS } from '../../../lib/school-calendar.ts';

export const SUBJECTS = [
  { name: 'English Home Language', code: 'ENG_HL', compulsory: true },
  { name: 'isiZulu First Additional Language', code: 'ZUL_FAL', compulsory: true },
  { name: 'Life Orientation', code: 'LIFE_ORI', compulsory: true },
  { name: 'Mathematics', code: 'MATH' },
  { name: 'Mathematical Literacy', code: 'MLIT' },
  { name: 'Physical Sciences', code: 'PHSC' },
  { name: 'Life Sciences', code: 'LFSC' },
  { name: 'Accounting', code: 'ACCN' },
  { name: 'Geography', code: 'GEOG' },
  { name: 'History', code: 'HIST' },
  { name: 'Business Studies', code: 'BSTD' },
  { name: 'Tourism', code: 'TOUR' },
];
const NO_TERM1_TOPICS = new Set(['History', 'Tourism']);

export const gradeId = (g) => `grade-${g}`;
export const subjectId = (g, code) => `subj-${g}-${code}`;

// Extra windows seeded by migration 20261109120700 (only the rows the timeline reaches matter).
const OTHER_WINDOWS = [
  { id: 't1-tests-2027', name: 'Term 1 tests 2027', short_name: 'Term 1 tests', kind: 'term_tests', grades: [10, 11, 12], start_date: '2027-02-15', end_date: '2027-03-19', verified: false },
  { id: 'supp-2027', name: 'NSC supplementary exams 2027', short_name: 'Supplementary exams', kind: 'supplementary', grades: [12], start_date: '2027-05-10', end_date: '2027-06-25', verified: false },
];

const NSC_2026 = [
  ['2026-10-13', 'English Home Language', 'Paper 1'],
  ['2026-10-20', 'Mathematics', 'Paper 1'], ['2026-10-20', 'Mathematical Literacy', 'Paper 1'],
  ['2026-10-23', 'Mathematics', 'Paper 2'], ['2026-10-23', 'Mathematical Literacy', 'Paper 2'],
  ['2026-10-27', 'Physical Sciences', 'Paper 1'], ['2026-10-28', 'Physical Sciences', 'Paper 2'],
  ['2026-10-30', 'Geography', 'Paper 1'], ['2026-11-02', 'Geography', 'Paper 2'],
  ['2026-11-05', 'Life Sciences', 'Paper 1'], ['2026-11-06', 'Life Sciences', 'Paper 2'],
  ['2026-11-10', 'isiZulu First Additional Language', 'Paper 1'], ['2026-11-12', 'Business Studies', 'Paper 1'],
  ['2026-11-13', 'English Home Language', 'Paper 2'], ['2026-11-17', 'isiZulu First Additional Language', 'Paper 2'],
  ['2026-11-18', 'Accounting', 'Paper 1'], ['2026-11-20', 'English Home Language', 'Paper 3'],
  ['2026-11-23', 'Business Studies', 'Paper 2'], ['2026-11-24', 'History', 'Paper 1'], ['2026-11-26', 'History', 'Paper 2'],
];

export function seedRows() {
  const grades = [10, 11, 12].map((g) => ({ id: gradeId(g), grade_number: g }));
  const subjects_catalog = [];
  const topics = [];
  for (const g of [10, 11, 12]) {
    for (const s of SUBJECTS) {
      const id = subjectId(g, s.code);
      subjects_catalog.push({ id, name: s.name, code: s.code, grade_id: gradeId(g), curriculum: 'CAPS', is_compulsory: !!s.compulsory, category: null });
      for (let term = 1; term <= 4; term++) {
        if (term === 1 && NO_TERM1_TOPICS.has(s.name)) continue;
        for (let n = 1; n <= 3; n++) topics.push({ id: `${id}-t${term}-${n}`, name: `${s.name} Gr ${g} T${term} topic ${n}`, subject_id: id, grade_number: g, term_number: term, topic_number: n });
      }
    }
  }
  const assessment_windows = [
    ...YEAR_END_WINDOWS.map((w) => ({ ...w, name: w.kind === 'nsc_final' ? `NSC final exams ${w.start_date.slice(0, 4)}` : `Grade 10-11 year-end exams ${w.start_date.slice(0, 4)}`, short_name: w.kind === 'nsc_final' ? 'NSC exams' : 'Year-end exams' })),
    ...OTHER_WINDOWS,
  ].map((w) => ({ scope: 'national', province: null, district: null, source: 'migration seed', ...w }));
  const supplementary = [{ id: 'supp27-hist-2', window_id: 'supp-2027', exam_type: 'supplementary', exam_date: '2027-05-12', start_time: '09:00:00', duration_minutes: 180, session: 'morning', subject_name: 'History', paper: 'Paper 2', scope: 'national', province: null, district: null, grade_number: 12 }];
  const exam_timetable = NSC_2026.map(([exam_date, subject_name, paper], i) => ({
    id: `nsc26-${i + 1}`, window_id: 'nsc-2026', exam_type: 'nsc_final', exam_date, start_time: '09:00:00', duration_minutes: 180,
    session: 'morning', subject_name, paper, scope: 'national', province: null, district: null, grade_number: 12,
  })).concat(supplementary);
  return {
    academic_years: ACADEMIC_YEARS.map((y) => ({ ...y })),
    school_terms: TERMS.map((t) => ({ year: t.year, term: t.term, start_date: t.start, end_date: t.end })),
    grades, subjects_catalog, topics, assessment_windows, exam_timetable,
    students: [], student_subjects: [], enrolments: [], enrolment_subjects: [], report_prompt_snoozes: [],
    analysis_jobs: [], learner_alerts: [], quiz_attempts: [], student_progress: [], learner_rewrites: [], documents: [],
  };
}
