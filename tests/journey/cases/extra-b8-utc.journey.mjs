// Extra check (not a catalogue case): suspected bug B8, server dates in UTC. Vercel functions run in
// UTC; the browser runs in SAST. At 00:30 SAST on closing day the server should already be on 9 Dec.
process.env.TZ = 'UTC';
const { tc, expect } = await import('./tc.mjs');
const { Learner } = await import('../harness/learner.mjs');

tc('X-B8', { persona: 'E8', date: '2026-12-09 00:30 SAST', bug: 'B8', title: 'on a UTC server, /api/report-prompt at 00:30 SAST on closing day asks for the Term 4 report', where: 'app/api/report-prompt/route.ts (new Date() on the server)' }, async () => {
  const l = new Learner('XB8');
  await l.signUp('2026-08-01T08:00:00Z', { grade: 11, subjects: ['English Home Language', 'isiZulu First Additional Language', 'Life Orientation', 'Mathematics', 'Physical Sciences', 'Geography', 'Life Sciences'] });
  l.at('2026-12-08T22:30:00Z');
  const { prompt } = await l.reportPromptApi();
  expect(prompt?.term, 4, 'server prompt at 2026-12-08T22:30Z (00:30 SAST on 9 Dec)');
});
