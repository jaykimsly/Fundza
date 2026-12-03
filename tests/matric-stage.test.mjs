import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { matricStage, ownPapersDone, papersLeft } from '../lib/school-calendar.ts';

const day = (iso) => new Date(`${iso}T09:00:00`);
const wroteNsc = '2026-08-09T06:31:53Z';

test('Grade 12 is still writing on the last NSC paper day', () => {
  assert.equal(matricStage(12, { today: day('2026-11-26'), joinedAt: wroteNsc }), null);
});

test('Grade 12 waits for results after the last paper, with a countdown', () => {
  const s = matricStage(12, { today: day('2026-12-03'), joinedAt: wroteNsc });
  assert.equal(s?.stage, 'results_pending');
  assert.equal(s?.daysToResults, 40);
  assert.equal(s?.released, '2027-01-12');
});

test('a learner whose own papers ended earlier waits for results before 26 Nov', () => {
  assert.equal(matricStage(12, { today: day('2026-11-20'), joinedAt: wroteNsc, papersDone: true })?.stage, 'results_pending');
});

test('results are out from release day until re-marks close, then matric done (0050)', () => {
  assert.equal(matricStage(12, { today: day('2027-01-12'), joinedAt: wroteNsc })?.stage, 'results_out');
  assert.equal(matricStage(12, { today: day('2027-01-25'), joinedAt: wroteNsc })?.stage, 'results_out');
  assert.equal(matricStage(12, { today: day('2027-01-26'), joinedAt: wroteNsc })?.stage, 'matric_done');
});

test('Grades 10 and 11, and next year\'s matrics, never get the stage', () => {
  assert.equal(matricStage(11, { today: day('2026-12-03'), joinedAt: wroteNsc }), null);
  assert.equal(matricStage(10, { today: day('2026-12-03'), joinedAt: wroteNsc }), null);
  assert.equal(matricStage(12, { today: day('2026-12-03'), joinedAt: '2026-12-02T10:00:00Z' }), null);
});

test('with enrolments, only a learner in Grade 12 in the exam year gets the stage', () => {
  const wrote = [{ academic_year: 2025, grade: 11 }, { academic_year: 2026, grade: 12 }];
  assert.equal(matricStage(12, { today: day('2026-12-03'), joinedAt: wroteNsc, enrolments: wrote })?.stage, 'results_pending');
  assert.equal(matricStage(12, { today: day('2027-01-20'), joinedAt: wroteNsc, enrolments: wrote })?.stage, 'results_out');
  // Repeating matric: wrote in 2026, back in Grade 12 for 2027.
  assert.equal(matricStage(12, { today: day('2027-01-20'), joinedAt: wroteNsc, enrolments: [...wrote, { academic_year: 2027, grade: 12 }] })?.stage, 'results_out');
});

test('a Grade 11 who moves up to Grade 12 in January does not get last year\'s results', () => {
  const movedUp = [{ academic_year: 2026, grade: 11 }, { academic_year: 2027, grade: 12 }];
  assert.equal(matricStage(12, { today: day('2027-01-13'), joinedAt: wroteNsc, enrolments: movedUp }), null);
  assert.equal(matricStage(12, { today: day('2027-01-25'), joinedAt: wroteNsc, enrolments: movedUp }), null);
});

test('without enrolments (null) the sign-up date alone decides, as before the migration', () => {
  assert.equal(matricStage(12, { today: day('2027-01-20'), joinedAt: wroteNsc, enrolments: null })?.stage, 'results_out');
  assert.equal(matricStage(12, { today: day('2027-01-20'), joinedAt: '2026-12-02T10:00:00Z', enrolments: [{ academic_year: 2026, grade: 12 }] }), null);
});

test('after re-marks close, a 2026 matric is "matric done"; next year\'s Grade 12s and late joiners are not (decision 0050)', () => {
  const today = new Date('2027-01-26T10:00:00+02:00');
  const wrote = [{ academic_year: 2026, grade: 12 }];
  assert.equal(matricStage(12, { today, joinedAt: '2026-02-01T08:00:00Z', enrolments: wrote })?.stage, 'matric_done');
  assert.equal(matricStage(12, { today: new Date('2027-06-01T10:00:00+02:00'), joinedAt: '2026-02-01T08:00:00Z', enrolments: wrote })?.stage, 'matric_done', 'stays done');
  assert.equal(matricStage(12, { today, joinedAt: '2026-02-01T08:00:00Z', enrolments: [{ academic_year: 2026, grade: 11 }, { academic_year: 2027, grade: 12 }] }), null, 'next year\'s Grade 12');
  assert.equal(matricStage(12, { today, joinedAt: '2026-02-01T08:00:00Z', enrolments: [...wrote, { academic_year: 2027, grade: 12 }] }), null, 'enrolled in Grade 12 again');
  assert.equal(matricStage(12, { today, joinedAt: '2026-11-30T08:00:00Z' }), null, 'joined after the last paper (B14)');
  assert.equal(matricStage(12, { today: new Date('2027-01-25T10:00:00+02:00'), joinedAt: '2026-02-01T08:00:00Z', enrolments: wrote })?.stage, 'results_out', 'last day of re-marks');
});

// --- Own papers done: the home page and the app bar agree (B7) -------------------------------

const examTerm = { phase: 'final_exams' };
const paper = (mine) => ({ mine });

test('papers left: the learner\'s own papers when their subjects are known, else any paper', () => {
  assert.equal(papersLeft({ subjectsKnown: true, papers: [paper(false), paper(true)] }), true);
  assert.equal(papersLeft({ subjectsKnown: true, papers: [paper(false)] }), false, 'only other subjects\' papers left');
  assert.equal(papersLeft({ subjectsKnown: false, papers: [paper(false)] }), true, 'subjects unknown: any paper counts');
  assert.equal(papersLeft(null), false, 'exam dates not loaded yet');
});

test('own papers done only in the NSC exam term once none of the learner\'s papers are left', () => {
  assert.equal(ownPapersDone({ term: examTerm, subjectsKnown: true, papers: [paper(false)] }), true);
  assert.equal(ownPapersDone({ term: examTerm, subjectsKnown: true, papers: [paper(true)] }), false);
  assert.equal(ownPapersDone({ term: { phase: 'teaching' }, subjectsKnown: true, papers: [] }), false, 'not an exam term');
  assert.equal(ownPapersDone({ term: null, subjectsKnown: true, papers: [] }), false, 'between terms');
  assert.equal(ownPapersDone(null), false);
});

test('a matric whose own last paper was 20 Nov waits for results from 21 Nov (TC-044, P3-64)', () => {
  const done = ownPapersDone({ term: examTerm, subjectsKnown: true, papers: [paper(false)] });
  const stage = matricStage(12, { today: day('2026-11-21'), joinedAt: wroteNsc, enrolments: [{ academic_year: 2026, grade: 12 }], papersDone: done });
  assert.equal(stage?.stage, 'results_pending');
  assert.equal(stage?.daysToResults, 52);
});

test('the app bar and the home page both take papersDone from ownPapersDone', async () => {
  const shell = await readFile('components/AppShell.tsx', 'utf8');
  const home = await readFile('app/page.tsx', 'utf8');
  assert.match(shell, /done: ownPapersDone\(d\)/);
  assert.match(shell, /matricStage\(learner\?\.grade, \{[^}]*papersDone[^}]*\}\)/);
  assert.match(home, /papersDone: ownPapersDone\(examDates\)/);
});
