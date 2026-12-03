// Extra check (not a catalogue case): new bug B17. getExamDates builds its "from" date with
// toISOString() of local midnight, which is the day before east of UTC, so in SAST (local dev, or any
// SAST process) yesterday's paper still counts as upcoming.
import { tc, expect } from './tc.mjs';
import { Learner } from '../harness/learner.mjs';

tc('X-B17', { persona: 'P3', date: '2026-11-21', bug: 'B17', title: 'in SAST, /api/exam-dates on 21 Nov no longer lists the 20 Nov paper', where: 'lib/exam-dates.ts:getExamDates (fromIso)' }, async () => {
  const l = new Learner('XB17');
  await l.signUp('2026-08-01T10:00', { grade: 12, subjects: ['English Home Language', 'isiZulu First Additional Language', 'Life Orientation', 'Mathematics', 'Physical Sciences', 'Geography', 'Life Sciences'] });
  l.at('2026-11-21T10:00');
  const d = await l.examDates();
  expect(d.papers.filter((p) => p.exam_date < '2026-11-21').map((p) => `${p.exam_date} ${p.subject_name} ${p.paper}`), [], 'past papers listed as upcoming');
});
