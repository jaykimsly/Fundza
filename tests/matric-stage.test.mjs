import test from 'node:test';
import assert from 'node:assert/strict';
import { matricStage } from '../lib/school-calendar.ts';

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
