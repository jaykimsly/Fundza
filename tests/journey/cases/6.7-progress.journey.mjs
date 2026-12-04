// Catalogue 6.7: daily and weekly progress (lib/quest.ts, app/progress, home missions). TC-170 … TC-183.
import { tc, expect, given } from './tc.mjs';
import { timeline, row } from '../simulate.mjs';
import { Learner } from '../harness/learner.mjs';
import { currentStreak, levelFromXp, practiceDays, xpFromAttempts } from '../../../lib/quest.ts';

const P1 = await timeline('P1');
const P3 = await timeline('P3');
const day = (iso) => new Date(`${iso}T20:00:00`);
const SUBJECTS7 = ['English Home Language', 'isiZulu First Additional Language', 'Life Orientation', 'Mathematics', 'Physical Sciences', 'Geography', 'Life Sciences'];

tc('TC-170', { persona: 'P1', title: '7/10 completed → 90 XP; an unfinished quiz earns its correct answers but no completion bonus', where: 'lib/quest.ts:xpFromAttempts' }, () => {
  expect(xpFromAttempts([{ score: 7, total_questions: 10, completed_at: '2026-01-01T15:30:00Z' }]), 90, 'completed');
  expect(xpFromAttempts([{ score: 7, total_questions: 10, completed_at: null }]), 70, 'unfinished (10 XP per correct answer, documented rule)');
});

tc('TC-171', { persona: 'P1', title: 'levels at 0, 100, 300, 600, 1000; toNext + intoLevel = level size', where: 'lib/quest.ts:levelFromXp' }, () => {
  expect([0, 100, 300, 600, 1000].map((x) => levelFromXp(x).level), [1, 2, 3, 4, 5], 'levels');
  for (const x of [0, 50, 450, 62820]) { const l = levelFromXp(x); expect(l.toNext + l.intoLevel, l.levelSize, `${x} XP`); }
});

tc('TC-172', { persona: 'P1', date: '2026-04-03/06', title: 'streak counts back from today, or from yesterday until tonight', where: 'lib/quest.ts:currentStreak' }, () => {
  const days = new Set(['2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04']);
  expect([currentStreak(days, day('2026-04-04')), currentStreak(days, day('2026-04-05')), currentStreak(days, day('2026-04-06'))], [4, 4, 0], 'streaks');
});

tc('TC-173', { persona: 'E8', date: '2026-08-10', title: '23:50 and 00:10 are two practice days; streak 3 with 8 Aug', where: 'lib/quest.ts:practiceDays' }, async () => {
  const r = row(await timeline('E8'), '2026-08-10');
  expect([r.daily.practisedToday, r.daily.streak, r.daily.real.days], [true, 3, 3], 'E8-03/04');
});

tc('TC-174', { persona: 'E7', date: '2026-04-06/08', title: 'Easter weekend: streak 4 on Family Day, 0 on Wednesday', where: 'lib/quest.ts:currentStreak' }, async () => {
  const E7 = await timeline('E7');
  expect([row(E7, '2026-04-06').daily.streak, row(E7, '2026-04-08').daily.streak], [4, 0], 'E7-04/05');
});

tc('TC-175', { persona: 'E6', date: '2026-07-21', title: 'back after a whole term: streak 1, XP unchanged by the gap', where: 'lib/quest.ts' }, async () => {
  const E6 = await timeline('E6');
  const before = row(E6, '2026-04-07').daily.xp;
  const r = row(E6, '2026-07-21');
  expect([r.daily.streak, r.daily.xp, row(E6, '2026-07-20').daily.xp], [1, before + 80, before], 'E6-06/07');
});

tc('TC-176', { persona: 'P3, P1', date: '2026-12-03', bug: 'B3', title: 'XP, level and days practised count every quiz, not the latest 500', where: 'app/page.tsx, app/progress/page.tsx, lib/quest-data.ts:loadQuestStats (limit 500)' }, () => {
  const p3 = row(P3, '2026-12-03').daily;
  const p1 = row(P1, '2026-12-03');
  expect([p3.xp, p3.level], [p3.real.xp, p3.real.level], `P3 XP/level shown (real ${p3.real.xp})`);
  expect(p1.weekly.progressDaysShown, p1.daily.real.days, 'P1 days practised on Progress');
});

tc('TC-177', { persona: 'P3', title: '"Answer 20 questions today" is done at 20; "Today" shows today\'s questions', where: 'lib/quest-data.ts:questStatsFrom; app/page.tsx' }, async () => {
  const l = P3.learner;
  l.at('2026-07-21T20:00');
  given(row(P3, '2026-07-21').daily.practisedToday, 'P3 practised twice that day');
  const h = await l.home();
  const q = h.quests.find((x) => x.title === 'Answer 20 questions today');
  expect([h.questionsToday, q?.done], [20, true], 'quest');
});

tc('TC-178', { persona: 'P1', title: 'focus = marked subject (not LO) with the largest target gap; upload quest done when every subject has a mark', where: 'app/page.tsx focus, unmarked' }, async () => {
  const l = new Learner('TC178');
  await l.signUp('2026-03-02T16:00', { grade: 11, subjects: SUBJECTS7, marks: { 'English Home Language': 60, 'isiZulu First Additional Language': 65, 'Life Orientation': 20, Mathematics: 45, 'Physical Sciences': 50, Geography: 66, 'Life Sciences': 64 } });
  l.at('2026-05-05T20:00');
  const h = await l.home();
  expect([h.focusName, h.quests[2].title, h.quests[2].done], ['Mathematics', 'Upload your newest test or report', true], 'mission');
});

tc('TC-179', { persona: 'P1', date: '2026-11-30', bug: 'B4', title: 'the Progress month grid includes today (30 Nov 2026)', where: 'app/progress/page.tsx:monthGrid' }, async () => {
  const l = P1.learner;
  const missing = [];
  for (const d of ['2026-03-30', '2026-03-31', '2026-08-31', '2026-11-30']) { l.at(`${d}T20:00`); if (!(await l.progress()).gridHasToday) missing.push(d); }
  expect(missing, [], 'days with no cell when they are today');
});

tc('TC-180', { persona: 'P1', date: '2026-11-30', bug: 'B4', title: '"N days practised" under the month heading counts this month', where: 'app/progress/page.tsx' }, async () => {
  const l = P1.learner;
  l.at('2026-11-30T20:00');
  const thisMonth = [...practiceDays(l.allAttempts())].filter((k) => k.startsWith('2026-11')).length;
  expect((await l.progress()).daysPractised, thisMonth, 'days practised shown under "November 2026"');
});

tc('TC-181', { persona: 'P1, P2, P3', date: '2026-11-26, 2026-11-29', title: 'Progress shows this week (Mon-Sun, SAST): days practised of 7, questions answered and accuracy (0050)', where: 'app/progress/page.tsx; lib/quest.ts:weekPractice' }, async () => {
  const shown = [];
  const want = [];
  for (const [tl, when] of [[P1, '2026-11-26'], [P3, '2026-11-29'], [await timeline('P2'), '2026-11-29']]) {
    const l = tl.learner;
    l.at(`${when}T20:00`);
    const p = await l.progress();
    // Expected straight from the attempts: SAST days from the Monday of the week up to Sunday.
    const monday = new Date(`${when}T12:00:00+02:00`);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const days = new Set(Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * 86_400_000).toISOString().slice(0, 10)));
    const sast = (iso) => new Date(new Date(iso).getTime() + 2 * 3600_000).toISOString().slice(0, 10);
    const week = l.allAttempts().filter((a) => a.completed_at && days.has(sast(a.completed_at)));
    const q = week.reduce((s, a) => s + a.total_questions, 0);
    shown.push(`${tl.learner.id} ${when}: ${p.week.days}/7, ${p.week.questions} q, ${p.week.accuracy}%`);
    want.push(`${tl.learner.id} ${when}: ${new Set(week.map((a) => sast(a.completed_at))).size}/7, ${q} q, ${q ? Math.round((week.reduce((s, a) => s + a.score, 0) / q) * 100) : null}%`);
  }
  expect(shown, want, 'weekly figure on Progress');
});

tc('TC-182', { persona: 'P1', title: 'accuracy = round(sum(score) / sum(total_questions) × 100)', where: 'app/progress/page.tsx' }, async () => {
  const l = P1.learner;
  l.at('2026-11-26T20:00');
  const p = await l.progress();
  expect(p.accuracy, 70, 'P1 (7/10 every quiz)');
});

tc('TC-183', { persona: 'E8', date: '2026-08-09 23:55 → 00:05', bug: 'B9', title: 'a home page left open past midnight resets "practised today" and "Today"', where: 'app/page.tsx today (lib/use-today.ts)' }, async () => {
  const l = new Learner('TC183');
  await l.signUp('2026-08-01T10:00', { grade: 11, subjects: SUBJECTS7 });
  l.practise('2026-08-09T23:50', 8);
  l.at('2026-08-09T23:55');
  const first = await l.home();
  l.at('2026-08-10T00:05');
  const later = await l.home({ mount: first.mount, attempts: await l.attemptsShown() });
  expect([later.questionsToday, later.quests[0].done], [0, false], 'after midnight on the same mount');
});
