// Extra check (not a catalogue case): bug B8, server dates. Vercel functions run in UTC; the browser
// runs in SAST. At 00:30 SAST on closing day the server should already be on 9 Dec. Checked with the
// process in UTC and in SAST (lib/sa-date.ts makes "today" the South African day in both).
import { tc, expect } from './tc.mjs';
import { Learner } from '../harness/learner.mjs';

tc('X-B8', { persona: 'E8', date: '2026-12-09 00:30 SAST', bug: 'B8', title: 'on a UTC or SAST server, /api/report-prompt at 00:30 SAST on closing day asks for the Term 4 report', where: 'app/api/report-prompt/route.ts (new Date() on the server)' }, async () => {
  const seen = {};
  for (const zone of ['UTC', 'Africa/Johannesburg']) {
    process.env.TZ = zone;
    const l = new Learner(`XB8-${zone}`);
    await l.signUp('2026-08-01T08:00:00Z', { grade: 11, subjects: ['English Home Language', 'isiZulu First Additional Language', 'Life Orientation', 'Mathematics', 'Physical Sciences', 'Geography', 'Life Sciences'] });
    l.at('2026-12-08T22:30:00Z');
    seen[zone] = (await l.reportPromptApi()).prompt?.term ?? null;
  }
  process.env.TZ = 'Africa/Johannesburg';
  expect(seen, { UTC: 4, 'Africa/Johannesburg': 4 }, 'server prompt at 2026-12-08T22:30Z (00:30 SAST on 9 Dec) per process zone');
});
