import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { NSC_RESULTS, matricStage, ownPapersDone, papersLeft } from '../lib/school-calendar.ts';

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

test('results are out from release day until re-marks close, then the stage ends', () => {
  assert.equal(matricStage(12, { today: day('2027-01-12'), joinedAt: wroteNsc })?.stage, 'results_out');
  assert.equal(matricStage(12, { today: day('2027-01-25'), joinedAt: wroteNsc })?.stage, 'results_out');
  assert.equal(matricStage(12, { today: day('2027-01-26'), joinedAt: wroteNsc }), null);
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
  // Joined after the last paper with a backfilled 2026 row (set from the sign-up date): next year's matric.
  assert.equal(matricStage(12, { today: day('2027-01-20'), joinedAt: '2026-12-02T10:00:00Z', enrolments: [{ academic_year: 2026, grade: 12, source: 'backfill' }] }), null);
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
  assert.match(shell, /done: (!!d && )?ownPapersDone\(d\)/);
  assert.match(shell, /matricStage\(learner\?\.grade, \{[^}]*papersDone[^}]*\}\)/);
  assert.match(home, /papersDone: ownPapersDone\(examDates\)/);
});

// --- After re-marks close: finished, not a new Grade 12 year (B13) ---------------------------

const wrote2026 = [{ academic_year: 2025, grade: 11 }, { academic_year: 2026, grade: 12 }];

test('a matric who wrote the NSC is finished once re-marks close', () => {
  assert.equal(matricStage(12, { today: day('2027-01-25'), joinedAt: wroteNsc, enrolments: wrote2026 })?.stage, 'results_out');
  const s = matricStage(12, { today: day('2027-01-26'), joinedAt: wroteNsc, enrolments: wrote2026 });
  assert.equal(s?.stage, 'finished');
  assert.equal(s?.examYear, 2026);
  assert.equal(s?.daysToResults, 0);
  // It lasts: a finished matric is still finished mid-2027 and in 2028.
  assert.equal(matricStage(12, { today: day('2027-06-01'), joinedAt: wroteNsc, enrolments: wrote2026 })?.stage, 'finished');
  assert.equal(matricStage(12, { today: day('2028-02-01'), joinedAt: wroteNsc, enrolments: wrote2026 })?.stage, 'finished');
});

test('a repeating matric (Grade 12 again in 2027) gets a normal Grade 12 year after re-marks', () => {
  const again = [...wrote2026, { academic_year: 2027, grade: 12 }];
  assert.equal(matricStage(12, { today: day('2027-01-20'), joinedAt: wroteNsc, enrolments: again })?.stage, 'results_out');
  assert.equal(matricStage(12, { today: day('2027-01-26'), joinedAt: wroteNsc, enrolments: again }), null);
});

test('a new 2027 matric is never finished, and nothing changes without enrolments', () => {
  const movedUp = [{ academic_year: 2026, grade: 11 }, { academic_year: 2027, grade: 12 }];
  assert.equal(matricStage(12, { today: day('2027-02-01'), joinedAt: wroteNsc, enrolments: movedUp }), null);
  assert.equal(matricStage(12, { today: day('2027-01-26'), joinedAt: wroteNsc, enrolments: null }), null);
  // Joined after the last paper (next year's matric): never finished for 2026.
  assert.equal(matricStage(12, { today: day('2027-02-01'), joinedAt: '2026-11-30T13:00:00Z', enrolments: [{ academic_year: 2026, grade: 12, source: 'backfill' }] }), null);
});

test('every screen handles the finished stage, and finished matrics get no exam alerts', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.match(read('components/AppShell.tsx'), /`NSC \$\{matric\.examYear\} completed`/);
  assert.match(read('app/page.tsx'), /matric\.stage === 'finished' \? \[/);
  assert.match(read('components/DocumentUploader.tsx'), /matric\.stage === 'results_pending' \? 'Term 3' : NSC_RESULTS_TERM/);
  assert.match(read('app/api/alerts/route.ts'), /examAlerts: !finished/);
  assert.match(read('lib/alerts.ts'), /examAlerts \? dates\.windows : \[\]/);
});

// --- NSC 2023-2025: each replayed year gets its own exam's dates (N3) ---------------------------

test('NSC rows are in exam-year order and each re-mark window closes before the next exam\'s last paper', () => {
  assert.deepEqual(NSC_RESULTS.map((r) => r.examYear), [2023, 2024, 2025, 2026]);
  for (let i = 1; i < NSC_RESULTS.length; i++) assert.ok(NSC_RESULTS[i - 1].remarkClose < NSC_RESULTS[i].lastPaper);
});

test('a 2024 matric sees the 2024 results dates, not 2026 (N3)', () => {
  const joined = '2024-02-01T08:00:00Z';
  const enrolments = [{ academic_year: 2024, grade: 12 }];
  assert.equal(matricStage(12, { today: day('2024-11-28'), joinedAt: joined, enrolments }), null, 'last paper day');
  const pending = matricStage(12, { today: day('2024-12-02'), joinedAt: joined, enrolments });
  assert.deepEqual([pending?.stage, pending?.examYear, pending?.released, pending?.daysToResults], ['results_pending', 2024, '2025-01-14', 43]);
  assert.equal(matricStage(12, { today: day('2024-11-20'), joinedAt: joined, enrolments, papersDone: true })?.examYear, 2024, 'own papers done early');
  const out = matricStage(12, { today: day('2025-01-14'), joinedAt: joined, enrolments });
  assert.deepEqual([out?.stage, out?.remarkClose], ['results_out', '2025-01-29']);
});

test('a 2024 writer is finished from 30 Jan 2025, also in late 2025 (B13 with N3)', () => {
  const enrolments = [{ academic_year: 2024, grade: 12 }];
  assert.equal(matricStage(12, { today: day('2025-01-29'), joinedAt: '2024-02-01T08:00:00Z', enrolments })?.stage, 'results_out');
  for (const d of ['2025-01-30', '2025-12-01']) {
    const s = matricStage(12, { today: day(d), joinedAt: '2024-02-01T08:00:00Z', enrolments });
    assert.deepEqual([s?.stage, s?.examYear], ['finished', 2024], d);
  }
});

test('2023 and 2025 matrics get their own exam\'s dates; a 2025 Grade 11 gets none', () => {
  const s23 = matricStage(12, { today: day('2023-12-20'), joinedAt: '2023-03-01T08:00:00Z', enrolments: [{ academic_year: 2023, grade: 12 }] });
  assert.deepEqual([s23?.examYear, s23?.released], [2023, '2024-01-19']);
  const s25 = matricStage(12, { today: day('2026-01-13'), joinedAt: '2024-03-01T08:00:00Z', enrolments: [{ academic_year: 2024, grade: 11 }, { academic_year: 2025, grade: 12 }] });
  assert.deepEqual([s25?.stage, s25?.examYear, s25?.remarkClose, s25?.verified], ['results_out', 2025, '2026-01-27', true]);
  assert.equal(matricStage(12, { today: day('2026-01-14'), joinedAt: '2024-03-01T08:00:00Z', enrolments: [{ academic_year: 2025, grade: 11 }, { academic_year: 2026, grade: 12 }] }), null);
});

// --- A Grade 12 who signs up after the last paper (B14) ---------------------------------------

test('signed up after the last paper and said "finishing 2026": they wrote, so the results stages apply', () => {
  const finishing = [{ academic_year: 2026, grade: 12, source: 'setup' }];
  const joined = '2026-11-30T13:00:00Z';
  assert.equal(matricStage(12, { today: day('2026-12-03'), joinedAt: joined, enrolments: finishing })?.stage, 'results_pending');
  assert.equal(matricStage(12, { today: day('2027-01-12'), joinedAt: joined, enrolments: finishing })?.stage, 'results_out');
  assert.equal(matricStage(12, { today: day('2027-01-26'), joinedAt: joined, enrolments: finishing })?.stage, 'finished');
});

test('signed up after the last paper for 2027: next year\'s matric, no stage', () => {
  const nextYear = [{ academic_year: 2027, grade: 12, source: 'setup' }];
  assert.equal(matricStage(12, { today: day('2026-12-03'), joinedAt: '2026-11-30T13:00:00Z', enrolments: nextYear }), null);
  assert.equal(matricStage(12, { today: day('2027-01-26'), joinedAt: '2026-11-30T13:00:00Z', enrolments: nextYear }), null);
});

test('the enrolment source is read, so a backfilled row keeps the sign-up-date rule', () => {
  assert.match(readFileSync(new URL('../lib/enrolment-history.ts', import.meta.url), 'utf8'), /select\('academic_year, grade, source'\)/);
});
