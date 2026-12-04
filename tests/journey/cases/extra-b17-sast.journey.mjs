// Extra check (not a catalogue case): bug B17. getExamDates built its "from" date with toISOString()
// of local midnight, which is the day before east of UTC, so in SAST (local dev, or any SAST process)
// yesterday's paper still counted as upcoming. Checked with the process in SAST and in UTC, at 08:00
// and at 00:30 SAST (22:30 UTC the day before).
import { tc, expect } from './tc.mjs';
import { Learner } from '../harness/learner.mjs';

tc('X-B17', { persona: 'P3', date: '2026-11-21', bug: 'B17', title: 'in SAST or UTC, /api/exam-dates on 21 Nov no longer lists the 20 Nov paper', where: 'lib/exam-dates.ts:getExamDates (fromIso)' }, async () => {
  const past = [];
  for (const zone of ['Africa/Johannesburg', 'UTC']) {
    process.env.TZ = zone;
    const l = new Learner(`XB17-${zone}`);
    await l.signUp('2026-08-01T08:00:00Z', { grade: 12, subjects: ['English Home Language', 'isiZulu First Additional Language', 'Life Orientation', 'Mathematics', 'Physical Sciences', 'Geography', 'Life Sciences'] });
    for (const at of ['2026-11-21T06:00:00Z', '2026-11-20T22:30:00Z']) {
      l.at(at);
      const d = await l.examDates();
      past.push(...d.papers.filter((p) => p.exam_date < '2026-11-21').map((p) => `${zone} ${at}: ${p.exam_date} ${p.subject_name} ${p.paper}`));
    }
  }
  process.env.TZ = 'Africa/Johannesburg';
  expect(past, [], 'past papers listed as upcoming');
});
