// Catalogue 6.6: festive plan (0039 end of year; 0040 pass check and gaps). TC-140 … TC-159.
import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { tc, expect, given } from './tc.mjs';
import { timeline, row } from '../simulate.mjs';
import { Learner } from '../harness/learner.mjs';
import { ROOT } from '../harness/source.mjs';
import { PUBLIC_HOLIDAYS, SCHOOL_HOLIDAYS } from '../../../lib/school-calendar.ts';
import { festiveBreak, festiveSessions, holidayStudyDays, reportShowsPass, spreadSessions } from '../../../lib/school-progress.ts';

const { loadFestivePlan, readFestivePrefs, writeFestivePrefs } = await import('@/lib/festive-plan');
const { FestivePlanView } = await import('@/components/FestivePlan');
const day = (iso) => new Date(`${iso}T09:00:00`);
const P2 = await timeline('P2');
const P3 = await timeline('P3');
const yearEnd2026 = SCHOOL_HOLIDAYS.find((x) => x.id === '2026-year-end-break');
const SUBJECTS7 = ['English Home Language', 'isiZulu First Additional Language', 'Life Orientation', 'Mathematics', 'Physical Sciences', 'Geography', 'Life Sciences'];
const planHtml = (plan) => renderToStaticMarkup(h(FestivePlanView, { plan, onRepeating() {}, onPublicHolidays() {} }));

async function planOf(tl, when, prefs = {}) {
  const l = tl.learner;
  l.at(when);
  const home = await l.home();
  given(home.festive && home.festiveGrade, `festive break on ${when}`);
  return loadFestivePlan(l.client, { studentId: l.studentId, grade: home.festiveGrade, holiday: home.festive, repeating: false, includePublicHolidays: false, ...prefs, today: new Date() });
}

tc('TC-140', { persona: 'P2', date: '2026-11-27/28', title: 'card from the day after the Grade 10-11 window until 12 Jan; none on 27 Nov', where: 'lib/school-progress.ts:festiveBreak' }, () => {
  expect(row(P2, '2026-11-27').festive, null, 'P2-94');
  expect([row(P2, '2026-11-28').festive?.card, row(P2, '2026-11-28').festive?.until, row(P2, '2027-01-12').festive?.card], ['Get ready for Grade 12', '2027-01-12', 'Get ready for Grade 12'], 'P2-95 … P2-105');
});

tc('TC-141', { persona: 'P2', title: 'in the year-end break the card shows even if examsDone is false; none from 13 Jan', where: 'lib/school-progress.ts:festiveBreak' }, () => {
  expect(festiveBreak({ grade: 11, examsDone: false, today: day('2026-12-15'), holidays: SCHOOL_HOLIDAYS })?.id, '2026-year-end-break', 'in the break');
  expect(festiveBreak({ grade: 11, examsDone: false, today: day('2027-01-13'), holidays: SCHOOL_HOLIDAYS }), null, '13 Jan (exams of the new year not done)');
});

tc('TC-142', { persona: 'P1', title: 'Grade 12 or no grade: no card', where: 'lib/school-progress.ts:festiveBreak' }, () => {
  expect([festiveBreak({ grade: 12, examsDone: true, today: day('2026-12-15'), holidays: SCHOOL_HOLIDAYS }), festiveBreak({ grade: null, examsDone: true, today: day('2026-12-15'), holidays: SCHOOL_HOLIDAYS })], [null, null], 'cards');
});

tc('TC-143', { persona: 'P2', date: '2026-11-28', title: 'before the break, study days start on its first day: 30 (34 with public holidays)', where: 'lib/school-progress.ts:holidayStudyDays' }, () => {
  const f = row(P2, '2026-11-28').festive;
  expect([f?.studyDays, f?.studyDaysWithPublicHolidays], [30, 34], 'P2-95');
});

tc('TC-144', { persona: 'P2', title: '16, 25, 26 Dec and 1 Jan skipped by default; included on opt-in', where: 'lib/school-progress.ts:holidayStudyDays' }, () => {
  const skipped = ['2026-12-16', '2026-12-25', '2026-12-26', '2027-01-01'];
  const off = holidayStudyDays({ holiday: yearEnd2026, today: day('2026-12-10'), publicHolidays: PUBLIC_HOLIDAYS });
  const on = holidayStudyDays({ holiday: yearEnd2026, today: day('2026-12-10'), publicHolidays: PUBLIC_HOLIDAYS, includePublicHolidays: true });
  expect([skipped.some((d) => off.includes(d)), skipped.every((d) => on.includes(d))], [false, true], 'days');
});

tc('TC-145', { persona: 'E7', title: 'a Sunday holiday skips its date and its observed Monday', where: 'lib/school-progress.ts:holidayStudyDays' }, () => {
  const days = holidayStudyDays({ holiday: { start_date: '2026-08-08', end_date: '2026-08-11' }, today: day('2026-08-08'), publicHolidays: PUBLIC_HOLIDAYS });
  expect(days, ['2026-08-08', '2026-08-11'], 'days');
});

tc('TC-146', { persona: 'P3', title: 'sessions: gaps first (weakest first), then previews interleaved by subject', where: 'lib/school-progress.ts:festiveSessions' }, () => {
  const s = festiveSessions(
    [{ subject: 'A', topics: [{ id: 'a1', name: 'a1' }, { id: 'a2', name: 'a2' }] }, { subject: 'B', topics: [{ id: 'b1', name: 'b1' }] }],
    [{ subject: 'Maths', percentage: 45, topics: [] }, { subject: 'Physics', percentage: 35, topics: [{ id: 'p', name: 'p' }] }],
  );
  expect(s.map((x) => `${x.kind}:${x.subject}:${x.topic?.id ?? '-'}`), ['gap:Physics:p', 'gap:Maths:-', 'preview:A:a1', 'preview:B:b1', 'preview:A:a2'], 'order');
});

tc('TC-147', { persona: 'P3', title: 'spreadSessions', where: 'lib/school-progress.ts:spreadSessions' }, () => {
  expect([spreadSessions([], ['d1']), spreadSessions([1], [])], [[], []], 'empty');
  expect(spreadSessions([1, 2, 3], ['d1', 'd2']).map((x) => x.day), ['d1', 'd1', 'd2'], 'more sessions than days');
  expect(spreadSessions([1, 2], ['d1', 'd2', 'd3', 'd4']).map((x) => x.day), ['d1', 'd3'], 'fewer');
});

tc('TC-148', { persona: 'P3', date: '2024-12-11', title: 'a passing Term 4 report: passShown, no "assumes you pass" callout', where: 'lib/festive-plan.ts:loadFestivePlan; reportShowsPass' }, async () => {
  expect(row(P3, '2024-12-12').festive?.passShown, true, 'P3-04');
  const plan = await planOf(P3, '2024-12-12T20:00');
  expect(planHtml(plan).includes('This plan assumes you pass'), false, 'callout');
});

tc('TC-149', { persona: 'P2', date: '2024-12-17', title: 'a failing Term 4 report (HL 35%) does not say "assumes you pass"; it says the marks are below the promotion rule and leads with "repeating" (decision 0049, Q3)', where: 'lib/festive-plan.ts:loadFestivePlan; lib/school-progress.ts:festiveStanding' }, async () => {
  expect(reportShowsPass([{ name: 'English Home Language', percentage: 35 }, ...[42, 55, 38, 33, 31, 36].map((p, i) => ({ name: `S${i}`, percentage: p }))]), false, 'pass check');
  const plan = await planOf(P2, '2024-12-20T20:00', { repeating: false });
  const html = planHtml(plan);
  expect([html.includes('This plan assumes you pass'), html.includes('below the Grade 10 promotion rule'), html.includes('not your official result'), /\bfail/i.test(html)], [false, true, true, false], 'P2-29 callout');
  expect(plan.targetGrade, 11, 'the plan stays on the next grade until the learner switches (0049: no automatic switch)');
});

tc('TC-150', { persona: 'P1', title: 'fewer than 6 marks: pass unknown, plan assumes a pass', where: 'lib/school-progress.ts:reportShowsPass' }, () => {
  expect(reportShowsPass([{ name: 'English Home Language', percentage: 70 }]), null, 'null');
});

tc('TC-151', { persona: 'P3', date: '2024-11-30', title: 'only a Term 3 report this year: used for gaps, passShown false', where: 'lib/festive-plan.ts:loadFestivePlan' }, () => {
  const f = row(P3, '2024-11-30').festive;
  expect([f?.report?.term, f?.passShown, f?.gaps[0]], ['Term 3', false, 'Physical Sciences 35%'], 'P3-02');
});

tc('TC-152', { persona: 'P3', title: 'gaps: report weak topics, else the 3 weakest practised topics, else one subject-level session', where: 'lib/festive-plan.ts:loadFestivePlan (gaps)' }, async () => {
  const l = new Learner('TC152');
  await l.signUp('2026-03-02T16:00', { grade: 11, subjects: SUBJECTS7 });
  for (let i = 0; i < 30; i++) l.practise(`2026-03-${String(3 + (i % 20)).padStart(2, '0')}T17:${String(10 + i).padStart(2, '0')}`, 3 + (i % 5));
  const r = await l.upload('2026-10-20T18:00', { term: 'Term 3', marks: { Mathematics: 40, 'Physical Sciences': 45, Geography: 30 } });
  r.job.result.subjects.find((s) => s.name === 'Mathematics').weak_topics = ['Functions'];
  l.db.tables.student_progress = l.db.tables.student_progress.filter((p) => !p.topic_id.includes('GEOG'));
  l.at('2026-11-30T20:00');
  const plan = await loadFestivePlan(l.client, { studentId: l.studentId, grade: 11, holiday: yearEnd2026, repeating: false, includePublicHolidays: false });
  const g = Object.fromEntries(plan.gaps.map((x) => [x.subject, x.topics.map((t) => t.name)]));
  expect([g.Mathematics, g['Physical Sciences']?.length, g.Geography], [['Functions'], 3, []], 'gap topics');
});

tc('TC-153', { persona: 'P2', date: '2024-12-17', title: 'repeating: "Your weakest Grade N topics", page title "Get ready for Grade N"', where: 'lib/festive-plan.ts (repeating); app/get-ready/page.tsx' }, async () => {
  const plan = await planOf(P2, '2024-12-20T20:00', { repeating: true });
  const html = planHtml(plan);
  expect([html.includes('Your weakest Grade 10 topics'), plan.subjects.every((s) => s.topics.length <= 4)], [true, true], 'plan');
  const src = readFileSync(`${ROOT}/app/get-ready/page.tsx`, 'utf8');
  expect(/Get ready for Grade \$\{prefs\.repeating \? grade : grade \+ 1\}/.test(src), true, 'page title follows the switch');
});

tc('TC-154', { persona: 'P2', date: '2024-12-17', bug: 'B6', title: 'with "repeating" on, the home card names Grade N (not N+1), like the page', where: 'components/FestivePlan.tsx:FestiveCard' }, () => {
  const r = row(P2, '2024-12-20');
  given(r.festive?.repeating === true, 'P2 switched to repeating');
  const gradeIn = (title) => Number(/Grade (\d+)/.exec(title)?.[1]);
  expect(gradeIn(r.festive.card), gradeIn(r.festive.page), `card "${r.festive.card}" vs page "${r.festive.page}"`);
});

tc('TC-155', { persona: 'P3', title: 'subjects already chosen for next year are used for the preview', where: 'lib/festive-plan.ts:loadFestivePlan' }, async () => {
  const l = new Learner('TC155');
  await l.signUp('2026-03-02T16:00', { grade: 11, subjects: SUBJECTS7 });
  l.db.tables.enrolment_subjects.push({ student_id: l.studentId, academic_year: 2027, subject_id: 'subj-11-TOUR' });
  l.at('2026-12-15T20:00');
  const plan = await loadFestivePlan(l.client, { studentId: l.studentId, grade: 11, holiday: yearEnd2026, repeating: false, includePublicHolidays: false });
  expect(plan.subjects.map((s) => s.subject), ['Tourism'], 'preview subjects');
});

tc('TC-156', { persona: 'P2', title: 'a next-grade subject without Term 1 topics: "Topics coming soon."', where: 'components/FestivePlan.tsx:FestivePlanView' }, async () => {
  const plan = await planOf(P2, '2026-12-15T20:00', { repeating: false });
  expect([plan.subjects.find((s) => s.subject === 'History')?.topics.length, planHtml(plan).includes('Topics coming soon.')], [0, true], 'History');
});

tc('TC-157', { persona: 'P2', title: 'localStorage blocked: switches off, plan still renders', where: 'lib/festive-plan.ts:readFestivePrefs/writeFestivePrefs' }, async () => {
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  try {
    writeFestivePrefs('x', { repeating: true, includePublicHolidays: true });
    expect(readFestivePrefs('x'), { repeating: false, includePublicHolidays: false }, 'prefs');
  } finally { globalThis.localStorage = saved; }
  const plan = await planOf(P2, '2026-12-15T20:00');
  expect(planHtml(plan).includes('Your holiday sessions'), true, 'renders');
});

tc('TC-158', { persona: 'P1', title: 'building the plan sends nothing to an AI provider', where: 'lib/festive-plan.ts (decision 0013)' }, async () => {
  const src = readFileSync(`${ROOT}/lib/festive-plan.ts`, 'utf8');
  expect([...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]).filter((m) => /ai|llm|genai|gemini|openai|anthropic/i.test(m)), [], 'AI imports');
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('no network'); };
  try { await planOf(P2, '2026-12-15T20:00'); } finally { globalThis.fetch = realFetch; }
  expect(calls, 0, 'network calls');
});

tc('TC-159', { persona: 'P3', date: '2026-01-05', title: '1-13 Jan 2026: the plan reads 2025 reports', where: 'lib/festive-plan.ts:loadFestivePlan (schoolYear)' }, () => {
  expect(row(P3, '2026-01-05').festive?.report, { term: 'Final Exam', academicYear: 2025 }, 'report used');
});
