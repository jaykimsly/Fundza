// Catalogue 6.3: rollover and subject review (0039 rollover; 0040 data model; 0045 RPC-only writes). TC-060 … TC-084.
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { tc, expect, given } from './tc.mjs';
import { timeline, row } from '../simulate.mjs';
import { Learner } from '../harness/learner.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, rawSlice, slice } from '../harness/source.mjs';
import { dbAvailable, psqlTry, SEED, as, asAnon, STUDENT_A, STUDENT_B, USER_A } from '../db/local-db.mjs';
import { ACADEMIC_YEARS, gradeYearChoice, schoolYear } from '../../../lib/school-calendar.ts';
import { carryOverSubjects, normaliseSubjectName, rolloverPrompt } from '../../../lib/school-progress.ts';
import { isMissingSchema } from '../../../lib/schema-guard.ts';

const { RolloverDialogView } = await import('@/components/RolloverDialog');
const day = (iso) => new Date(`${iso}T09:00:00`);
const years = ACADEMIC_YEARS;
const view = (prompt, subjects = []) => renderToStaticMarkup(h(RolloverDialogView, { prompt, subjects, onAnswer() {}, onToggle() {}, onSave() {}, onBack() {} }));
const SUBJECTS7 = ['English Home Language', 'isiZulu First Additional Language', 'Life Orientation', 'Mathematics', 'Physical Sciences', 'Geography', 'Life Sciences'];
const noDb = dbAvailable ? undefined : 'no local Postgres (run tests/journey/db/setup.sh)';

/** A Grade 10/11 learner who joined in 2026 and is asked on 13 Jan 2027. */
async function grade11In2027(id) {
  const l = new Learner(id);
  await l.signUp('2026-03-02T16:00', { grade: 11, subjects: SUBJECTS7, marks: { Mathematics: 58, 'Physical Sciences': 61 } });
  l.at('2027-01-13T07:00');
  return l;
}

tc('TC-060', { persona: 'P3, P2', date: '2025-01-15, 2026-01-17', title: '"Did you pass to Grade N+1?" with both answers on the first sign-in from learners_start', where: 'lib/school-progress.ts:rolloverPrompt; components/RolloverDialog.tsx' }, async () => {
  const P3 = await timeline('P3');
  expect(row(P3, '2025-01-15').actions.find((a) => a.startsWith('rollover shown')), 'rollover shown: Did you pass to Grade 11? (2025, step ask)', 'P3-10');
  const html = view({ year: 2025, fromGrade: 10, step: 'ask', toGrade: null, passed: null, verified: true });
  expect(['Did you pass to Grade 11?', 'Yes, I&#x27;m in Grade 11', 'I&#x27;m repeating Grade 10'].map((t) => html.includes(t)), [true, true, true], 'dialog text');
});

tc('TC-061', { persona: 'E5', date: '2027-01-12', title: 'no dialog the day before learners_start', where: 'lib/school-progress.ts:rolloverPrompt' }, async () => {
  expect(row(await timeline('E5'), '2027-01-12').rollover, null, 'E5-06');
});

tc('TC-062', { persona: 'P1', date: '2027-01-13 … 25', title: 'Grade 12 is never asked', where: 'lib/school-progress.ts:rolloverPrompt' }, async () => {
  const P1 = await timeline('P1');
  expect(P1.rows.filter((r) => r.date >= '2026-01-15' && r.rollover).map((r) => r.date), [], 'days with a dialog');
});

tc('TC-063', { persona: 'P3', date: '2025', title: 'no dialog once this year is confirmed', where: 'lib/school-progress.ts:rolloverPrompt' }, async () => {
  const P3 = await timeline('P3');
  expect(P3.rows.filter((r) => r.date > '2025-01-15' && r.date < '2026-01-14' && r.rollover).map((r) => r.date), [], 'days with a dialog in 2025');
});

tc('TC-064', { persona: 'P2', title: 'answer saved but no subjects: the picker resumes', where: 'lib/school-progress.ts:rolloverPrompt (step subjects)' }, async () => {
  const l = await grade11In2027('TC064');
  await l.rollover('2027-01-13T07:05', { passed: true, stopAfterAnswer: true });
  const p = l.rolloverState();
  expect([p?.step, p?.toGrade, p?.passed], ['subjects', 12, true], 'reload');
});

tc('TC-065', { persona: 'P2', date: '2025-01-18', title: '"I\'m repeating Grade 10": enrolment (2025, 10, passed false), all subjects preselected, grade stays 10', where: 'components/RolloverDialog.tsx; confirm_enrolment' }, async () => {
  const P2 = await timeline('P2');
  const e = P2.learner.db.tables.enrolments.find((x) => x.academic_year === 2025);
  expect([e?.grade, e?.passed, !!e?.confirmed_at], [10, false, true], 'enrolment 2025');
  const saved = P2.learner.events.find((x) => x.type === 'rollover-saved' && x.year === 2025);
  expect(saved?.subjects.length, 7, 'all 7 subjects kept');
  expect(row(P2, '2025-02-01').grade, 10, 'students.grade');
});

tc('TC-066', { persona: 'P1', title: '"Yes" from Grade 11: Grade 12 catalogue, last year\'s subjects and marks carried, compulsory preselected', where: 'components/RolloverDialog.tsx subject step; carryOverSubjects' }, async () => {
  const l = await grade11In2027('TC066');
  const { rows } = await l.rolloverPicker(12);
  const pick = (n) => rows.find((r) => r.name === n);
  expect([pick('Mathematics').selected, pick('Mathematics').carried, pick('Mathematics').current], [true, true, 58], 'Mathematics');
  expect([pick('Accounting').selected, pick('Life Orientation').selected], [false, true], 'not taken / compulsory');
  const html = view({ year: 2027, fromGrade: 11, step: 'subjects', toGrade: 12, passed: true, verified: true }, rows);
  expect([html.includes('Your Grade 12 subjects'), html.includes(' · last year')], [true, true], 'picker text');
});

tc('TC-067', { persona: 'P3', title: 'fewer than 6 ticked: "Save subjects" disabled; the save says "Choose at least 6 subjects."', where: 'components/RolloverDialog.tsx:RolloverDialogView, save' }, () => {
  const subjects = Array.from({ length: 5 }, (_, i) => ({ subject_id: `s${i}`, name: `S${i}`, is_compulsory: false, selected: true, carried: true, current: 0, target: 60 }));
  const html = view({ year: 2027, fromGrade: 11, step: 'subjects', toGrade: 12, passed: true, verified: true }, subjects);
  expect(/<button[^>]*disabled=""[^>]*>Save subjects<\/button>/.test(html), true, 'Save disabled');
  expect(rawSlice('components/RolloverDialog.tsx', 'const save = async', 'Choose at least ${MIN_SUBJECTS} subjects.').includes('Choose at least ${MIN_SUBJECTS} subjects.'), true, 'message');
});

tc('TC-068', { persona: 'E4', date: '2025-01-15', title: 'Mathematics never preselects Mathematical Literacy; swapping saves both changes', where: 'lib/school-progress.ts:carryOverSubjects' }, async () => {
  const c = carryOverSubjects([{ id: 'm', name: 'Mathematics' }], [{ id: 'ml', name: 'Mathematical Literacy' }, { id: 'm11', name: 'Mathematics' }]);
  expect(c.selected, ['m11'], 'preselected');
  const E4 = await timeline('E4');
  const subs = row(E4, '2025-02-01').subjects;
  expect([subs.includes('Mathematical Literacy'), subs.includes('Mathematics')], [true, false], 'E4-02 subjects');
  const subs26 = row(E4, '2026-02-01').subjects;
  expect([subs26.includes('Tourism'), subs26.includes('Geography')], [true, false], 'E4-04 subjects');
});

tc('TC-069', { persona: 'E4', title: 'normaliseSubjectName', where: 'lib/school-progress.ts:normaliseSubjectName' }, () => {
  expect(normaliseSubjectName('English HL'), normaliseSubjectName('English Home Language'), 'HL');
  expect(normaliseSubjectName('isiZulu FAL'), normaliseSubjectName('isiZulu First Additional Language'), 'FAL');
  expect([normaliseSubjectName('Mathematics Grade 11'), normaliseSubjectName('Mathematics Gr. 12')], ['mathematics', 'mathematics'], 'grade labels');
});

tc('TC-070', { persona: 'E4', title: 'a subject with no match is unmatched and not preselected', where: 'lib/school-progress.ts:carryOverSubjects' }, () => {
  const c = carryOverSubjects([{ id: 'x', name: 'Agricultural Sciences' }], [{ id: 'g', name: 'Geography' }]);
  expect([c.unmatched.map((u) => u.name), c.selected], [['Agricultural Sciences'], []], 'carry');
});

const CAT11 = ['30000000-0000-4000-8000-000000001101', '30000000-0000-4000-8000-000000001102'];
const subjectsJson = (ids) => `'${JSON.stringify(ids.map((id) => ({ subject_id: id, current_percentage: 50, target_percentage: 60 })))}'::jsonb`;
// Six subject ids for Grade 11 (the seed has two; confirm_enrolment needs 6, so four more are added).
const MORE11 = `insert into public.subjects_catalog (id, name, code, grade_id) select ('30000000-0000-4000-8000-00000000110' || n)::uuid, 'Subject ' || n, 'S' || n, '20000000-0000-4000-8000-000000000011' from generate_series(3, 6) n;`;
const SIX11 = [...CAT11, ...[3, 4, 5, 6].map((n) => `30000000-0000-4000-8000-00000000110${n}`)];
// The local database runs on the real clock, so the current school year comes from it.
const B18_MIGRATION = '20261203155000_enrolment_backfill_active_year.sql';
const USER_C = '00000000-0000-4000-8000-00000000000c';
const STUDENT_C = '10000000-0000-4000-8000-00000000000c';
const migrationSql = (file) => readFileSync(path.join(ROOT, 'supabase/migrations', file), 'utf8');
/** The lines of a migration from the one containing `start` up to (not including) the one containing `end`. */
const migrationSection = (file, start, end) => { const sql = migrationSql(file); return sql.slice(sql.indexOf(start), sql.indexOf(end)); };
const year = () => (dbAvailable ? Number(psqlTry("select public.school_year_of((now() at time zone 'Africa/Johannesburg')::date)").out.split('\n').pop()) : 2026);

tc('TC-071', { persona: 'P1', title: 'confirm_enrolment refuses a subject from another grade (22023) and writes nothing', where: 'migration 20261203130000:confirm_enrolment', skip: noDb }, () => {
  const r = psqlTry(`${SEED}${MORE11}${as(USER_A)} select public.confirm_enrolment(${year()}, 11, null, 'setup', ${subjectsJson([...SIX11.slice(0, 5), '30000000-0000-4000-8000-000000001201'])})`);
  expect(/A subject is not offered in Grade 11/.test(r.error || ''), true, `error "${r.error?.split('\n')[0]}"`);
  const n = psqlTry(`${SEED}${MORE11}${as(USER_A)} select count(*) from public.enrolments`);
  expect(n.out.split('\n').pop(), '0', 'rows written');
});

tc('TC-072', { persona: 'P1', title: 'anon cannot execute confirm_enrolment; a learner writes only their own rows', where: 'migration 20261203130000 grants; current_student_id()', skip: noDb }, () => {
  const anon = psqlTry(`${SEED}${MORE11}${asAnon} select public.confirm_enrolment(${year()}, 11, null, 'setup', ${subjectsJson(SIX11)})`);
  expect(/permission denied for function confirm_enrolment/.test(anon.error || ''), true, `anon: "${anon.error?.split('\n')[0]}"`);
  const own = psqlTry(`${SEED}${MORE11}${as(USER_A)} select public.confirm_enrolment(${year()}, 11, null, 'setup', ${subjectsJson(SIX11)}); reset role; select string_agg(student_id::text, ',') from public.enrolments`);
  expect(own.out.split('\n').pop(), STUDENT_A, 'rows written');
});

tc('TC-073', { persona: 'P1', title: 'the latest year updates students.grade and subjects; an older year does not', where: 'migration 20261203130000:confirm_enrolment', skip: noDb }, () => {
  const latest = psqlTry(`${SEED}${MORE11}${as(USER_A)} select public.confirm_enrolment(${year()}, 11, null, 'setup', ${subjectsJson(SIX11)}); reset role; select (select grade from students where id = '${STUDENT_A}') || ':' || (select count(*) from student_subjects where student_id = '${STUDENT_A}')`);
  expect(latest.out.split('\n').pop(), '11:6', 'students.grade:subjects');
  const older = psqlTry(`${SEED}${MORE11}${as(USER_A)} select public.confirm_enrolment(${year() - 1}, 11, null, 'setup', ${subjectsJson(SIX11)})`);
  expect(/Only the current or next school year/.test(older.error || ''), true, `older year: "${older.error?.split('\n')[0]}"`);
});

tc('TC-074', { persona: 'P1', title: 'RLS: a learner reads only their own enrolments, enrolment subjects and snoozes, and cannot write enrolments directly', where: 'migration 20261203130000 RLS', skip: noDb }, () => {
  const setup = `${SEED} insert into public.enrolments (student_id, academic_year, grade, source, confirmed_at) values ('${STUDENT_A}', 2026, 11, 'backfill', now()), ('${STUDENT_B}', 2026, 11, 'backfill', now());
    insert into public.report_prompt_snoozes (student_id, academic_year, term, snoozed_until) values ('${STUDENT_A}', 2026, 3, now()), ('${STUDENT_B}', 2026, 3, now());`;
  const r = psqlTry(`${setup}${as(USER_A)} select (select count(*) from public.enrolments) || ':' || (select count(*) from public.report_prompt_snoozes) || ':' || (select count(*) from public.enrolments where student_id = '${STUDENT_B}')`);
  expect(r.out.split('\n').pop(), '1:1:0', 'visible rows (enrolments:snoozes:other learner)');
  const w = psqlTry(`${setup}${as(USER_A)} insert into public.enrolments (student_id, academic_year, grade, source) values ('${STUDENT_A}', 2027, 12, 'rollover')`);
  expect(/row-level security|permission denied/.test(w.error || ''), true, `direct insert: "${w.error?.split('\n')[0]}"`);
});

tc('TC-075', { persona: 'P1', title: 'backfill: every Grade 10-12 learner active in 2026 has a 2026 enrolment (0039 Consequences)', bug: 'B18', where: `migration ${B18_MIGRATION} (corrects 20261203130000's backfill)`, skip: noDb }, () => {
  // Production order: 20261203130000's backfill runs first (as on the day it is applied), then the fix.
  // A joined 2026; B joined June 2025 and practised in 2026 (still Grade 11); C joined in 2025 and was
  // last active in 2025, so their grade is 2025's and the 2026 row is left to the rollover (B15).
  const r = psqlTry(`${SEED} update public.students set created_at = '2025-06-01T08:00:00Z' where id = '${STUDENT_B}';
    insert into auth.users (id, email) values ('${USER_C}', 'c@example.test');
    insert into public.students (id, auth_user_id, full_name, grade, grade_id, created_at) values ('${STUDENT_C}', '${USER_C}', 'Learner C', 10, '20000000-0000-4000-8000-000000000010', '2025-03-01T08:00:00Z');
    insert into public.quiz_attempts (student_id, score, total_questions, completed_at) values ('${STUDENT_B}', 7, 10, '2026-05-04T15:00:00Z'), ('${STUDENT_C}', 7, 10, '2025-09-01T15:00:00Z');
    insert into public.student_subjects (student_id, subject_id) values ('${STUDENT_B}', '30000000-0000-4000-8000-000000001101');
    ${migrationSection('20261203130000_enrolments_and_report_prompts.sql', '-- Backfill:', '-- Reports uploaded before this migration')}
    ${migrationSql(B18_MIGRATION)}
    select string_agg(full_name || '=' || academic_year || '/' || (select count(*) from public.enrolment_subjects es where es.student_id = e.student_id and es.academic_year = e.academic_year), ', ' order by full_name, academic_year)
    from public.enrolments e join public.students on students.id = e.student_id`);
  given(!r.error, `SQL ran: ${r.error?.split('\n')[0]}`);
  expect(r.out.split('\n').pop(), 'Learner A=2026/0, Learner B=2026/1, Learner C=2025/0', 'enrolment year/subjects per learner (B joined 2025, practised in 2026, still Grade 11)');
});

tc('TC-076', { persona: 'P2', title: 'no enrolment rows: asked if joined before learners_start, not if joined after', where: 'lib/school-progress.ts:rolloverPrompt' }, () => {
  expect(rolloverPrompt({ enrolments: [], currentGrade: 10, joinedAt: '2026-06-01T10:00:00Z', today: day('2027-01-13'), years })?.step, 'ask', 'joined 2026');
  expect(rolloverPrompt({ enrolments: [], currentGrade: 10, joinedAt: '2027-01-13T10:00:00Z', today: day('2027-01-20'), years }), null, 'joined 2027');
});

tc('TC-077', { persona: 'P1', date: '2024-01-17', bug: 'B1', title: 'a Dec 2023 sign-up for Grade 10 is not asked "Did you pass to Grade 11?" in Jan 2024', where: 'app/setup/page.tsx; lib/school-progress.ts:rolloverPrompt' }, async () => {
  const P1 = await timeline('P1');
  expect(P1.rows.filter((r) => r.date >= '2024-01-17' && r.date <= '2024-12-31' && r.actions.some((a) => a.startsWith('rollover shown'))).map((r) => r.date), [], 'days the dialog showed in 2024');
  expect(P1.learner.db.tables.enrolments.find((e) => e.academic_year === 2024)?.passed ?? null, null, '2024 enrolment passed (no false "repeating")');
});

tc('TC-078', { persona: 'E9', date: '2027-01-13', title: 'an account created on 1 Jan 2027 says which year its grade is for: "2026" is asked "Did you pass to Grade 12?" on 13 Jan, "2027" is not (decision 0047, Q1)', where: 'app/setup/page.tsx; lib/school-calendar.ts:gradeYearChoice' }, async () => {
  const E9 = await timeline('E9');
  expect(row(E9, '2027-01-13').actions.find((a) => a.startsWith('rollover shown')), 'rollover shown: Did you pass to Grade 12? (2027, step ask)', 'E9-03 (answered "2026: the grade I am finishing")');
  // The same sign-up answering "2027: the grade I start on 13 Jan".
  const next = new Learner('TC078next');
  await next.signUp('2027-01-01T10:00', { grade: 11, subjects: SUBJECTS7, gradeYear: 'next' });
  next.at('2027-01-13T17:00');
  expect([next.db.tables.enrolments.map((e) => `${e.academic_year} Gr ${e.grade}`).join(', '), next.rolloverState()], ['2027 Gr 11', null], 'next year: a 2027 Grade 11 enrolment and no rollover');
  // The question is only asked between Term 4 and the next school year.
  expect([gradeYearChoice(day('2027-01-01')) && `${gradeYearChoice(day('2027-01-01')).current.year}/${gradeYearChoice(day('2027-01-01')).next.year}`, gradeYearChoice(day('2027-01-13'))], ['2026/2027', null], 'window');
});

tc('X-Q3', { persona: 'P2', date: '2025-01-18', title: '"Did you pass?" notes a Term 4 report below the promotion rule, without calling it a fail or choosing for the learner (Q3)', where: 'components/RolloverDialog.tsx; lib/school-progress.ts:rolloverReportNote' }, async () => {
  const fail = { 'English Home Language': 35, 'isiZulu First Additional Language': 45, 'Life Orientation': 55, Mathematics: 38, 'Physical Sciences': 32, Geography: 41, 'Life Sciences': 44 };
  const l = new Learner('XQ3');
  await l.signUp('2024-02-03T16:00', { grade: 10, subjects: SUBJECTS7 });
  await l.upload('2024-12-17T17:00', { term: 'Term 4', marks: fail });
  l.at('2025-01-18T17:00');
  const prompt = l.rolloverState();
  given(prompt?.step === 'ask' && prompt.year === 2025 && prompt.fromGrade === 10, 'asked about 2025 from Grade 10');
  const note = await l.rolloverNote(prompt);
  const html = renderToStaticMarkup(h(RolloverDialogView, { prompt, subjects: [], reportNote: note, onAnswer() {}, onToggle() {}, onSave() {}, onBack() {} }));
  expect([html.includes('below the promotion rule'), html.includes('not your official result'), /\bfail/i.test(html), html.indexOf('Yes, I&#x27;m in Grade 11') < html.indexOf('repeating Grade 10')], [true, true, false, true], 'note, wording, both answers in the usual order');
  // A passing report, or none, adds nothing.
  const pass = new Learner('XQ3pass');
  await pass.signUp('2024-02-03T16:00', { grade: 10, subjects: SUBJECTS7 });
  await pass.upload('2024-12-17T17:00', { term: 'Term 4', marks: Object.fromEntries(Object.keys(fail).map((k) => [k, 62])) });
  pass.at('2025-01-18T17:00');
  const none = new Learner('XQ3none');
  await none.signUp('2024-02-03T16:00', { grade: 10, subjects: SUBJECTS7 });
  none.at('2025-01-18T17:00');
  expect([await pass.rolloverNote(), await none.rolloverNote()], [null, null], 'pass / no report');
});

tc('TC-079', { persona: 'P2', title: 'a skipped school year still gets its enrolment row (0039: one row per learner per school year)', bug: 'B15', where: 'lib/school-progress.ts:rolloverPrompt; answer_missed_year (migration 20261203170000)' }, async () => {
  const l = new Learner('TC079');
  await l.signUp('2025-02-03T16:00', { grade: 10, subjects: SUBJECTS7 });
  const r = await l.rollover('2027-01-20T17:00', { passed: true });
  given(r?.shown?.fromGrade === 10 && r.shown.year === 2026 && r.shown.missed, 'asked about 2026 first, from Grade 10');
  expect(l.db.tables.enrolments.map((e) => `${e.academic_year} Gr ${e.grade}${e.confirmed_at ? '' : ' (unconfirmed)'}`).sort(), ['2025 Gr 10', '2026 Gr 11', '2027 Gr 12'], 'enrolment years');
  expect(view(r.shown).includes('In 2026, did you pass to Grade 11?'), true, 'missed-year question');
  if (dbAvailable) {
    // The SQL (the local database's clock is the real one, so "this year" is year()).
    const y = year();
    const setup = `${SEED} update public.students set created_at = '${y - 2}-02-03T08:00:00Z', grade = 10, grade_id = '20000000-0000-4000-8000-000000000010' where id = '${STUDENT_A}';
      insert into public.enrolments (student_id, academic_year, grade, source, confirmed_at) values ('${STUDENT_A}', ${y - 2}, 10, 'setup', now());`;
    const ok = psqlTry(`${setup}${as(USER_A)} select public.answer_missed_year(${y - 1}, 11, true); reset role; select string_agg(academic_year || ':' || grade || ':' || (confirmed_at is not null), ',' order by academic_year) from public.enrolments where student_id = '${STUDENT_A}'`);
    expect(ok.out.split('\n').pop(), `${y - 2}:10:true,${y - 1}:11:true`, 'local Postgres: missed year saved, confirmed');
    const current = psqlTry(`${setup}${as(USER_A)} select public.answer_missed_year(${y}, 11, true)`);
    expect(/Only a school year Fundza missed/.test(current.error || ''), true, `the current year: "${current.error?.split('\n')[0]}"`);
    const skip = psqlTry(`${setup}${as(USER_A)} select public.answer_missed_year(${y - 1}, 12, true)`);
    expect(/does not follow/.test(skip.error || ''), true, `two grades up: "${skip.error?.split('\n')[0]}"`);
    const anon = psqlTry(`${setup}${asAnon} select public.answer_missed_year(${y - 1}, 11, true)`);
    expect(/permission denied for function answer_missed_year/.test(anon.error || ''), true, `anon: "${anon.error?.split('\n')[0]}"`);
  }
});

tc('TC-080', { persona: 'P2', title: '"Change answer" then reload shows the question again, not the old answer', bug: 'B16', where: 'components/RolloverDialog.tsx back; withdraw_rollover_answer (migration 20261203160000)' }, async () => {
  const l = await grade11In2027('TC080');
  await l.rollover('2027-01-13T07:05', { passed: true, stopAfterAnswer: true });
  given(l.rolloverState()?.step === 'subjects', 'answered, on the subject step');
  const back = await l.changeAnswer('2027-01-13T07:06');
  given(!back.error && back.prompt?.step === 'ask', `"Change answer" shows the question (${back.error})`);
  expect(l.rolloverState()?.step, 'ask', 'after "Change answer" and a reload');
  if (dbAvailable) {
    // The SQL: the learner's unconfirmed answer is removed; a confirmed year is refused; anon cannot run it.
    const y = year();
    const answer = `${SEED} update public.students set created_at = '2025-02-01T08:00:00Z', grade = 10, grade_id = '20000000-0000-4000-8000-000000000010' where id = '${STUDENT_A}';
      insert into public.enrolments (student_id, academic_year, grade, source, confirmed_at) values ('${STUDENT_A}', ${y - 1}, 10, 'backfill', now()), ('${STUDENT_A}', ${y}, 11, 'rollover', null), ('${STUDENT_B}', ${y}, 11, 'rollover', null);`;
    const r = psqlTry(`${answer}${as(USER_A)} select public.withdraw_rollover_answer(${y}); reset role; select string_agg(student_id::text || ':' || academic_year, ',' order by student_id, academic_year) from public.enrolments where academic_year = ${y}`);
    expect(r.out.split('\n').pop(), `${STUDENT_B}:${y}`, 'local Postgres: rows left for this year (only the other learner\'s)');
    const confirmed = psqlTry(`${answer} update public.enrolments set confirmed_at = now() where student_id = '${STUDENT_A}' and academic_year = ${y}; ${as(USER_A)} select public.withdraw_rollover_answer(${y})`);
    expect(/already confirmed/.test(confirmed.error || ''), true, `confirmed year: "${confirmed.error?.split('\n')[0]}"`);
    const anon = psqlTry(`${answer}${asAnon} select public.withdraw_rollover_answer(${y})`);
    expect(/permission denied for function withdraw_rollover_answer/.test(anon.error || ''), true, `anon: "${anon.error?.split('\n')[0]}"`);
  }
});

tc('TC-081', { persona: 'P1', title: 'profile edit updates this year\'s enrolment only when a confirmed row exists', where: 'app/profile/edit/page.tsx save' }, async () => {
  const run = async (l) => {
    const before = l.db.tables.enrolments.length;
    const { code } = slice('app/profile/edit/page.tsx', 'const year = schoolYear()?.year;', 'if (enrolError && !isMissingSchema(enrolError))', { suffix: '\n}' });
    const fn = new (Object.getPrototypeOf(async () => {}).constructor)('supabase', 'schoolYear', 'student', 'nextYear', 'hasNextYear', 'gradeNumber', 'rows', 'isMissingSchema', code);
    const rows = l.subjectRows().map((r) => ({ subject_id: r.subject_id, current_percentage: 70, target_percentage: 80 }));
    await fn(l.client, schoolYear, { id: l.studentId }, null, false, 11, rows, isMissingSchema);
    return [before, l.db.tables.enrolments.length, l.db.tables.enrolments.find((e) => e.academic_year === 2026)?.source];
  };
  const withRow = new Learner('TC081a');
  await withRow.signUp('2026-03-02T16:00', { grade: 11, subjects: SUBJECTS7 });
  withRow.at('2026-05-01T10:00');
  expect(await run(withRow), [1, 1, 'profile'], 'confirmed row → updated');
  const none = new Learner('TC081b');
  await none.signUp('2026-03-02T16:00', { grade: 11, subjects: SUBJECTS7 });
  none.db.tables.enrolments = [];
  none.at('2026-05-01T10:00');
  expect(await run(none), [0, 0, undefined], 'no row → none created');
});

tc('TC-082', { persona: 'P2', date: '2024-01-20', title: 'setup writes an enrolment for the school year with source setup; a missing migration is ignored', where: 'app/setup/page.tsx' }, async () => {
  const P2 = await timeline('P2');
  const e = P2.learner.db.tables.enrolments.find((x) => x.academic_year === 2024);
  expect([e?.grade, e?.source], [10, 'setup'], 'P2-02 enrolment');
  const old = new Learner('TC082', { missingSchema: true });
  await old.signUp('2026-03-02T16:00', { grade: 11, subjects: SUBJECTS7 });
  expect([old.grade, old.db.tables.enrolments.length], [11, 0], 'before the migration');
});

tc('TC-083', { persona: 'P1', title: 'unverified year: "New school year · 2027 (provisional dates)"', where: 'components/RolloverDialog.tsx:RolloverDialogView' }, () => {
  expect(view({ year: 2027, fromGrade: 11, step: 'ask', toGrade: null, passed: null, verified: false }).includes('New school year · 2027 (provisional dates)'), true, 'label');
});

tc('TC-084', { persona: 'P1', title: 'migration missing: no dialog; a missing confirm_enrolment closes the dialog quietly', where: 'components/RolloverDialog.tsx load/save' }, async () => {
  const l = new Learner('TC084', { missingSchema: true });
  await l.signUp('2026-03-02T16:00', { grade: 11, subjects: SUBJECTS7 });
  l.at('2027-01-13T07:00');
  const read = await l.client.from('enrolments').select('academic_year, grade, passed, confirmed_at').eq('student_id', l.studentId);
  const load = rawSlice('components/RolloverDialog.tsx', 'const { data, error: loadError }', 'setPrompt(rolloverPrompt(');
  given(/if \(loadError\) \{.*return; \}/.test(load), 'load returns before setPrompt on a read error');
  expect([!!read.error, isMissingSchema(read.error)], [true, true], 'enrolments read');
  const save = await l.client.rpc('confirm_enrolment', {});
  expect(isMissingSchema(save.error), true, 'confirm_enrolment missing → quiet close');
});
