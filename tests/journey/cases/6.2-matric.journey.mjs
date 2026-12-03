// Catalogue 6.2: matric stage (Grade 12). TC-040 … TC-053.
import { tc, expect, given } from './tc.mjs';
import { timeline, row } from '../simulate.mjs';
import { uploaderDefault } from '../harness/learner.mjs';
import { matricStage, NSC_RESULTS } from '../../../lib/school-calendar.ts';

const day = (iso) => new Date(`${iso}T09:00:00`);
const P1 = await timeline('P1');
const P3 = await timeline('P3');
const E2 = await timeline('E2');
const apostrophe = (s) => s.replace(/’/g, "'");

tc('TC-040', { persona: 'P1', date: '2026-11-26/27', title: 'no stage on the last paper; results_pending with 46 days the day after', where: 'lib/school-calendar.ts:matricStage' }, () => {
  expect(row(P1, '2026-11-26').matricStage, null, 'P1-94');
  expect(row(P1, '2026-11-27').matricStage, { stage: 'results_pending', daysToResults: 46, examYear: 2026 }, 'P1-95');
});

tc('TC-041', { persona: 'P1', date: '2026-12-03', title: 'app bar and home line on 3 Dec', where: 'components/AppShell.tsx; app/page.tsx' }, () => {
  const r = row(P1, '2026-12-03');
  expect([r.appBar, apostrophe(r.homeLine)], ['NSC done · results in 40 days', "NSC 2026 finished. Here's what to do while you wait."], 'P1-97');
});

tc('TC-042', { persona: 'P1', date: '2027-01-11/12', title: '"results in 1 day", then results out', where: 'components/AppShell.tsx:termLabel' }, () => {
  expect(row(P1, '2027-01-11').appBar, 'NSC done · results in 1 day', 'P1-104');
  expect([row(P1, '2027-01-12').matricStage?.stage, row(P1, '2027-01-12').appBar], ['results_out', 'NSC results out · re-marks until 25 January'], 'P1-105');
});

tc('TC-043', { persona: 'P1', date: '2027-01-25/26', title: 'results_out through 25 Jan; from 26 Jan "matric done" (0050), not results_out', where: 'lib/school-calendar.ts:matricStage' }, () => {
  expect(row(P1, '2027-01-25').matricStage?.stage, 'results_out', '25 Jan');
  expect(matricStage(12, { today: day('2027-01-26'), joinedAt: '2023-12-15T14:00:00Z' })?.stage, 'matric_done', '26 Jan');
});

tc('TC-044', { persona: 'P3', date: '2026-11-21 … 26', bug: 'B7, B17', title: 'own last paper 20 Nov: home and app bar both show results pending from 21 Nov', where: 'components/AppShell.tsx:termLabel (no papersDone); lib/exam-dates.ts:getExamDates (fromIso)' }, () => {
  const issues = [];
  for (const d of ['2026-11-21', '2026-11-23', '2026-11-26']) {
    const r = row(P3, d);
    if (r.matricStage?.stage !== 'results_pending') issues.push(`${d} home: ${r.matricStage?.stage ?? 'no stage'}`);
    if (!r.appBar.startsWith('NSC done')) issues.push(`${d} app bar: ${r.appBar}`);
  }
  expect(issues, [], 'disagreements');
});

tc('TC-045', { persona: 'E3', date: '2026-12-03', bug: 'B14', title: 'a late-joining Grade 12 is treated one way: no results stage AND no "exams done" for an NSC they did not write', where: 'lib/school-calendar.ts:matricStage vs calendarStatus' }, async () => {
  const r = row(await timeline('E3'), '2026-12-03');
  expect([r.matricStage, r.appBar.startsWith('Year-end exams done')], [null, false], 'E3-02');
});

tc('TC-046', { persona: 'P2, E1', date: '2027-01-19 … 25', bug: 'B0', title: 'a new Grade 12 (2027) gets no NSC 2026 results stage', where: 'lib/school-calendar.ts:matricStage (joinedAt only)' }, async () => {
  const P2 = await timeline('P2');
  const E1 = await timeline('E1');
  expect([row(P2, '2027-01-25').grade, row(P2, '2027-01-25').matricStage], [12, null], 'P2-108');
  expect([row(E1, '2027-01-25').grade, row(E1, '2027-01-25').matricStage], [12, null], 'E1-11');
});

tc('TC-047', { persona: 'E9', date: '2027-01-25', title: 'account from 1 Jan 2027 → no stage in Grade 12', where: 'lib/school-calendar.ts:matricStage' }, async () => {
  const r = row(await timeline('E9'), '2027-01-25');
  expect([r.grade, r.matricStage], [12, null], 'E9-04');
});

tc('TC-048', { persona: 'P1', date: '2026-12-03, 2027-01-12', title: 'matric quests while pending and once out', where: 'app/page.tsx:quests' }, () => {
  expect(row(P1, '2026-12-03').quests, ['Check your APS against your university choices', 'Know your options if a result disappoints', 'Optional: keep your skills sharp'], 'pending');
  expect(row(P1, '2027-01-12').quests, ['Add your NSC results', 'Re-mark or rewrite?', 'Optional: keep your skills sharp'], 'out');
});

tc('TC-049', { persona: 'P1', date: '2026-12-03', title: 'unverified results date adds "(date not yet confirmed by the DBE)"', where: 'app/page.tsx mission paragraph' }, async () => {
  given(NSC_RESULTS[0].verified === false, 'NSC_RESULTS unverified');
  const l = (await timeline('P1')).learner;
  l.at('2026-12-03T20:00');
  const h = await l.home();
  expect(h.missionText.includes('(date not yet confirmed by the DBE)'), true, `"${h.missionText}"`);
});

tc('TC-050', { persona: 'E2', date: '2026-10-06, 2026-10-14', title: 'exam mode quests and countdown heading', where: 'app/page.tsx:examMode' }, async () => {
  expect(row(E2, '2026-10-06').quests, ['Revise for English Home Language Paper 1', 'Answer 20 questions today', 'Do one timed past-paper section'], 'E2-04 quests');
  expect(row(E2, '2026-10-14').missionHeading, 'Final exams: 43 days to go. Stay sharp.', 'heading while the window is live');
});

tc('TC-051', { persona: 'E3', date: '2026-12-03', title: 'Grade 12 in Term 4 with no papers left and no stage: "NSC exams finished"', where: 'app/page.tsx:termLabel' }, async () => {
  const l = (await timeline('E3')).learner;
  l.at('2026-12-03T20:00');
  const h = await l.home();
  expect([h.matric, h.termLabel], [null, 'NSC exams finished'], 'home');
});

tc('TC-052', { persona: 'E2', date: '2026-12-03, 2027-01-12', title: 'matric uploader options and default term', where: 'components/DocumentUploader.tsx' }, async () => {
  const E2l = E2.learner;
  E2l.at('2026-12-03T20:00');
  const pending = matricStage(12, { joinedAt: E2l.student.created_at });
  E2l.at('2027-01-12T20:00');
  const out = matricStage(12, { joinedAt: E2l.student.created_at });
  const upload = E2l.events.find((e) => e.type === 'upload' && e.term === 'NSC results');
  given(upload, 'E2 uploaded NSC results');
  expect([uploaderDefault({ matric: pending }), uploaderDefault({ matric: out })], ['Term 3', 'NSC results'], 'defaults');
  const ev = E2l.events.find((e) => e.type === 'upload' && e.term === 'Term 3');
  expect(ev.status, 202, 'trial report accepted');
});

tc('TC-053', { persona: 'E2, P1, P2, E3', date: '2027-01-26', title: 'after re-marks close a 2026 matric gets "Matric done" (results and next steps, no Grade 12 teaching); next year\'s Grade 12 and late joiners do not (0050)', where: 'lib/school-calendar.ts:matricStage; app/page.tsx; components/AppShell.tsx' }, async () => {
  const seen = {};
  for (const [name, tl] of [['E2', E2], ['P1', P1], ['P2', await timeline('P2')], ['E3', await timeline('E3')]]) {
    const l = tl.learner;
    l.at('2027-01-26T20:00');
    const h = await l.home();
    seen[name] = { appBar: l.appBar(await l.shellLearner()).termLabel, stage: h.matric?.stage ?? null, quests: h.quests.map((q) => q.title) };
  }
  expect([seen.E2.appBar, seen.E2.stage, seen.P1.appBar, seen.P1.stage], ['Matric 2026 done', 'matric_done', 'Matric 2026 done', 'matric_done'], '2026 matrics (E2, P1) on 26 Jan 2027');
  expect(seen.E2.quests.some((q) => /^Practise |Answer \d+ questions today/.test(q)), false, `E2 has no Grade 12 teaching missions (${seen.E2.quests.join(' / ')})`);
  expect(seen.P1.quests.slice(0, 2), ['Check your APS against your university choices', 'Plan your tertiary applications'], 'P1 next steps (NSC results added, none below the pass mark)');
  expect([seen.P2.stage, seen.E3.stage], [null, null], 'a 2027 Grade 12 (P2) and a late joiner (E3) get no matric-done stage');
  // A subject below the pass mark puts the supplementary exams first.
  const l = P1.learner;
  const maths = l.db.tables.student_subjects.find((r) => r.student_id === l.studentId && l.db.tables.subjects_catalog.find((c) => c.id === r.subject_id)?.name === 'Mathematics');
  const before = maths.current_percentage;
  maths.current_percentage = 25;
  try {
    const h = await l.home();
    expect([h.quests[0].title, h.quests[0].href, /Mathematics is below the pass mark/.test(h.missionText)], ['Register for supplementary exams: Mathematics', '/profile#rewrites', true], 'P1 with Mathematics at 25%: first quest and summary');
  } finally {
    maths.current_percentage = before;
  }
});
