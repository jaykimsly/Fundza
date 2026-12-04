// Catalogue 6.4: report prompt and filing (0039 Term 4 baseline; 0040 report rules). TC-090 … TC-118.
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { tc, expect, given } from './tc.mjs';
import { timeline, row } from '../simulate.mjs';
import { Learner, uploaderDefault } from '../harness/learner.mjs';
import { rawSlice } from '../harness/source.mjs';
import { dbAvailable, psqlTry, SEED, STUDENT_A, USER_A } from '../db/local-db.mjs';
import { ACADEMIC_YEARS, TERMS } from '../../../lib/school-calendar.ts';
import { reportAcademicYear, reportPrompt, reportPromptState } from '../../../lib/school-progress.ts';

const { ReportBannerView } = await import('@/components/ReportBanner');
const { NextRequest } = await import('next/server');
const promptRoute = await import('@/app/api/report-prompt/route');
const analyzeRoute = await import('@/app/api/analyze/route');
const { loadReportPrompt } = await import('@/lib/report-prompt');

const day = (iso, time = '09:00') => new Date(`${iso}T${time}:00`);
const years = ACADEMIC_YEARS;
const terms = TERMS;
const P1 = await timeline('P1');
const P2 = await timeline('P2');
const E5 = await timeline('E5');
const SUBJECTS7 = ['English Home Language', 'isiZulu First Additional Language', 'Life Orientation', 'Mathematics', 'Physical Sciences', 'Geography', 'Life Sciences'];
const confirmed = (academic_year, grade, extra = {}) => ({ academic_year, grade, passed: null, confirmed_at: '2026-01-14T07:00:00Z', ...extra });
const banner = (prompt) => renderToStaticMarkup(h(ReportBannerView, { prompt, onSnooze() {} }));

async function learner(id, when, grade = 11, opts = {}) {
  const l = new Learner(id, opts);
  await l.signUp(when, { grade, subjects: SUBJECTS7 });
  return l;
}

tc('TC-090', { persona: 'P2, E5', date: '2026-10-06', title: 'Term 4 before closing day without a Term 3 report: "Term 3 now", closing day = learners_end', where: 'lib/school-progress.ts:reportPrompt' }, () => {
  expect(row(P2, '2026-10-06').reportPrompt, 'Term 3 now (2026, Gr 11); Term 4 reminder on 2026-12-09', 'P2-89');
  expect(row(E5, '2026-12-03').reportPrompt, 'Term 3 now (2026, Gr 10); Term 4 reminder on 2026-12-09', 'E5-03');
});

tc('TC-091', { persona: 'P1', date: '2024-10-01', title: 'Term 3 already uploaded: no prompt in Term 4', where: 'lib/school-progress.ts:reportPrompt' }, () => {
  expect(P1.rows.filter((r) => r.date >= '2024-10-01' && r.date < '2024-12-11' && r.reportPrompt !== 'none').map((r) => r.date), [], 'days with a prompt in 2024 Term 4');
});

tc('TC-092', { persona: 'P2', date: '2026-12-09', title: 'closing day: Term 4 required', where: 'lib/school-progress.ts:reportPrompt' }, () => {
  expect(row(P2, '2026-12-09').reportPrompt, 'Term 4 required (2026, Gr 11)', 'P2-97');
});

tc('TC-093', { persona: 'P2', date: '2026-12-10 … 2027-01-12', title: 'year-end holidays: the Term 4 report of the year just ended', where: 'lib/school-progress.ts:reportPrompt' }, () => {
  const wrong = P2.rows.filter((r) => r.date >= '2026-12-10' && r.date <= '2027-01-12' && !(r.reportPromptRaw?.academicYear === 2026 && r.reportPromptRaw?.term === 4));
  expect(wrong.map((r) => `${r.date}: ${r.reportPrompt}`), [], 'days not asking for the 2026 Term 4 report');
});

tc('TC-094', { persona: 'P2', date: '2026-01-14, 2027-01-13', title: 'Term 1: still last year\'s Term 4 report under the grade then', where: 'lib/school-progress.ts:reportPrompt (Term 1 branch)' }, () => {
  expect(row(P2, '2026-01-14').reportPrompt, 'Term 4 required (2025, Gr 10)', 'P2-65');
  expect(row(P2, '2027-01-20').reportPrompt, 'Term 4 required (2026, Gr 11)', 'after moving to Grade 12');
});

tc('TC-095', { persona: 'E4', date: '2026-01-20', title: 'Grade 11 → 12: still asked for the Grade 11 Term 4 report in Term 1', where: 'lib/school-progress.ts:reportPrompt' }, async () => {
  expect(row(await timeline('E4'), '2026-01-20').reportPrompt, 'Term 4 required (2025, Gr 11)', 'E4-05');
});

tc('TC-096', { persona: 'P2', title: 'fallback grade: a repeater keeps the grade, a promoted learner was one below', where: 'lib/school-progress.ts:reportPrompt fallback' }, () => {
  const base = { uploads: [], today: day('2026-02-01'), years, terms, currentGrade: 10 };
  expect(reportPrompt({ ...base, enrolments: [confirmed(2026, 10, { passed: false })] })?.grade, 10, 'repeater');
  expect(reportPrompt({ ...base, currentGrade: 11, enrolments: [confirmed(2026, 11, { passed: true })] })?.grade, 10, 'promoted');
});

tc('TC-097', { persona: 'E5', date: '2027-03-20', title: 'no prompt after Term 1 ends', where: 'lib/school-progress.ts:reportPrompt' }, () => {
  const l = E5.learner;
  const enrolments = l.db.tables.enrolments;
  expect(reportPrompt({ currentGrade: l.grade, enrolments, uploads: [], today: day('2027-03-19'), years, terms })?.term, 4, 'last day of Term 1');
  expect(reportPrompt({ currentGrade: l.grade, enrolments, uploads: [], today: day('2027-03-20'), years, terms }), null, 'E5-10');
});

tc('TC-098', { persona: 'E5', title: 'Terms 1-3 (outside Term 4, after Term 1): no prompt', where: 'lib/school-progress.ts:reportPrompt' }, () => {
  expect(E5.rows.filter((r) => r.account && r.date >= '2026-04-01' && r.date < '2026-10-06' && r.reportPrompt !== 'none').map((r) => r.date), [], 'E5 days with a prompt');
});

tc('TC-099', { persona: 'P1', date: '2026', title: 'Grade 12 is never prompted, including Term 4 2026', where: 'lib/school-progress.ts:reportPrompt' }, () => {
  expect(P1.rows.filter((r) => r.date >= '2026-01-14' && r.reportPrompt !== 'none').map((r) => r.date), [], 'P1 days with a prompt in Grade 12');
});

tc('TC-100', { persona: 'P3', date: '2025-12-10', title: '"Final Exam" counts as Term 4', where: 'lib/school-progress.ts:isTerm4Label' }, async () => {
  const P3 = await timeline('P3');
  expect([row(P3, '2025-12-10').reportPrompt, row(P3, '2025-12-15').reportPrompt], ['none', 'none'], 'P3-33/34');
});

tc('TC-101', { persona: 'P2', title: 'uploads from before the migration are filed under the right school year (Term 4 sent in January → last year)', bug: 'B12', where: 'migration 20261203130000 analysis_jobs backfill', skip: dbAvailable ? undefined : 'no local Postgres' }, () => {
  const r = psqlTry(`${SEED} insert into public.analysis_jobs (id, student_id, user_id, status, term, created_at) values
      ('j1', '${STUDENT_A}', '${USER_A}', 'completed', 'Term 4', '2027-01-05T08:00:00Z'), ('j2', '${STUDENT_A}', '${USER_A}', 'completed', 'Term 3', '2026-10-20T08:00:00Z');
    update public.analysis_jobs set academic_year = null;
    ${backfillSql()}
    select string_agg(id || '=' || academic_year, ',' order by id) from public.analysis_jobs`);
  expect(r.out.split('\n').pop(), 'j1=2026,j2=2026', `backfilled years ${r.error ? r.error.split('\n')[0] : ''}`);
});

function backfillSql() {
  // The analysis_jobs backfill statement exactly as the migration has it.
  return rawSlice('supabase/migrations/20261203130000_enrolments_and_report_prompts.sql', 'update public.analysis_jobs j', 'where j.id = d.id and j.academic_year is null;');
}

tc('TC-102', { persona: 'P2', date: '2024-10-01', title: '"I don\'t have it yet": snoozed for 3 days, banner hidden, prompt returns snoozedUntil', where: 'app/api/report-prompt/route.ts:POST' }, () => {
  const r = row(P2, '2024-10-01');
  expect([r.reportPromptRaw?.snoozedUntil?.slice(0, 16), r.banner], ['2024-10-04T17:00', false], 'P2-24 (19:00 SAST + 3 days)');
});

tc('TC-103', { persona: 'P2', title: 'snoozing a report Fundza is not asking for → 400', where: 'app/api/report-prompt/route.ts:POST' }, async () => {
  const l = await learner('TC103', '2026-03-02T16:00');
  l.at('2026-10-20T19:00');
  const res = await promptRoute.POST(new NextRequest({ academicYear: 2026, term: 4 }));
  expect([res.status, res.body.error], [400, 'Fundza is not asking for that report.'], 'response');
});

tc('TC-104', { persona: 'P2', date: '2026-11-03, 2026-11-24', title: 'a second snooze upserts the same row; the later end wins', where: 'report_prompt_snoozes primary key; POST upsert' }, () => {
  const rows = P2.learner.db.tables.report_prompt_snoozes.filter((s) => s.academic_year === 2026 && s.term === 3);
  expect([rows.length, rows[0]?.snoozed_until.slice(0, 10)], [1, '2026-11-27'], '2026 Term 3 snoozes');
});

tc('TC-105', { persona: 'P2', date: '2024-10-05', title: 'after a snooze runs out: the prompt is back and expiredSnooze is its end', where: 'lib/school-progress.ts:reportPromptState' }, async () => {
  const l = P2.learner;
  l.at('2024-10-05T20:00');
  const s = await loadReportPrompt(l.client, { studentId: l.studentId, grade: 10 }, new Date('2024-10-05T20:00:00'));
  expect([s.prompt?.term, s.prompt?.snoozedUntil, s.expiredSnooze?.slice(0, 10)], [3, null, '2024-10-04'], 'state');
});

tc('TC-106', { persona: 'all', title: 'schema missing or failed read: off, no prompt, no alerts, one warning', where: 'lib/school-progress.ts:reportPromptState; lib/report-prompt.ts' }, async () => {
  const l = await learner('TC106', '2026-03-02T16:00', 11, { missingSchema: true });
  const warnings = [];
  const warn = console.warn;
  console.warn = (m) => warnings.push(String(m));
  try {
    l.at('2026-10-20T19:00');
    const a = await l.reportPromptApi();
    await l.visit('2026-10-21T19:00');
    await l.visit('2026-10-22T19:00');
    expect([a.enabled, a.prompt, l.db.tables.learner_alerts.filter((x) => x.kind === 'report_needed').length], [false, null, 0], 'missing');
  } finally { console.warn = warn; }
  expect(warnings.filter((w) => w.includes('report prompt')).length <= 1, true, `report-prompt warnings: ${warnings.length}`);
  expect(reportPromptState({ enrolments: { data: null }, jobs: { data: null }, snoozes: { data: null } }, { schema: 'error', currentGrade: 11, years, terms }).enabled, false, 'read error');
});

tc('TC-107', { persona: 'P2', date: '2026-02-10', title: 'an uploaded report is listed in `uploaded` and its unread alerts are closed', where: 'lib/school-progress.ts:reportPromptState; closeUploadedReportAlerts' }, () => {
  const open = P2.learner.db.tables.learner_alerts.filter((a) => a.dedupe_key.startsWith('report:2025:t4') && !a.read_at);
  expect(open.map((a) => a.dedupe_key), [], 'unread 2025 Term 4 alerts after the upload');
});

tc('TC-108', { persona: 'P2', title: 'banner text for Term 3 and Term 4, buttons, provisional note', where: 'components/ReportBanner.tsx:ReportBannerView' }, () => {
  const t3 = banner({ academicYear: 2026, term: 3, grade: 11, reason: 'term3_now', closingDay: '2026-12-09', snoozedUntil: null, verified: true });
  const t4 = banner({ academicYear: 2026, term: 4, grade: 11, reason: 'term4_after_close', closingDay: '2026-12-09', snoozedUntil: null, verified: false });
  expect(['Add your Term 3 report', 'School closes on 9 Dec: upload your Term 4 report then too.', 'Upload Term 3 report', 'I don&#x27;t have it yet'].map((x) => t3.includes(x)), [true, true, true, true], 'Term 3 banner');
  expect(['Add your 2026 Term 4 report', 'Your Grade 11 year-end report', 'Upload Term 4 report', '(School dates are provisional.)'].map((x) => t4.includes(x)), [true, true, true, true], 'Term 4 banner');
});

tc('TC-109', { persona: 'P2', title: 'the banner never blocks the app', where: 'components/ReportBanner.tsx; app/page.tsx' }, () => {
  const html = banner({ academicYear: 2026, term: 3, grade: 11, reason: 'term3_now', closingDay: '2026-12-09', snoozedUntil: null, verified: true });
  expect([/role="dialog"|aria-modal/.test(html), /fd-crop-backdrop/.test(html)], [false, false], 'modal markers');
  expect(rawSlice('app/page.tsx', '{schoolYearReady && reportAsk && <ReportBanner', '<section className="fd-mission"').includes('fd-mission'), true, 'mission rendered alongside the banner');
});

tc('TC-110', { persona: 'P3', date: '2024-11-06', title: 'the uploader defaults to the asked term and files it under the asked year and grade only while selected', where: 'components/DocumentUploader.tsx (filing)' }, async () => {
  const asked = { term: 'Term 3', academicYear: 2024, grade: 10 };
  expect(uploaderDefault({ asked }), 'Term 3', 'default term');
  const P3 = await timeline('P3');
  const up = P3.learner.events.find((e) => e.type === 'upload' && e.date === '2024-11-06');
  expect([up.filing, up.academicYear, up.reportGrade], [{ academicYear: 2024, reportGrade: 10 }, 2024, 10], 'P3-01 filing');
  const later = P3.learner.events.find((e) => e.type === 'upload' && e.date === '2025-03-28');
  expect(later.filing, {}, 'a term that is not asked sends no filing');
});

tc('TC-111', { persona: 'P2', title: 'a Term 4 report sent in Term 1 or the holidays before it is filed under last year; other terms under this year', where: 'lib/school-progress.ts:reportAcademicYear' }, () => {
  expect([reportAcademicYear('Term 4', day('2027-02-01'), years, terms), reportAcademicYear('Final Exam', day('2026-12-20'), years, terms), reportAcademicYear('Term 3', day('2027-02-01'), years, terms)], [2026, 2026, 2027], 'years');
});

tc('TC-112', { persona: 'P1', date: '2026-01-05', title: 'a Term 4 report on 5 Jan 2026 is filed under 2025', where: 'lib/school-progress.ts:reportAcademicYear' }, () => {
  expect(reportAcademicYear('Term 4', day('2026-01-05'), years, terms), 2025, 'year');
});

tc('TC-113', { persona: 'P2', title: '/api/analyze ignores an academicYear two years back', where: 'app/api/analyze/route.ts' }, async () => {
  const l = await learner('TC113', '2026-03-02T16:00');
  const r = await l.upload('2026-10-20T19:00', { term: 'Term 2', marks: {} });
  given(r.job, 'job');
  l.at('2026-10-20T19:30');
  const res = await analyzeRoute.POST(new NextRequest({ mode: 'text', content: 'TC113 second', term: 'Term 3', studentId: l.studentId, academicYear: 2024 }));
  const job = l.db.tables.analysis_jobs.find((j) => j.id === res.body.job.id);
  expect(job.academic_year, 2026, 'filed year');
});

tc('TC-114', { persona: 'P2', title: 'report_grade: enrolment grade, else the asked grade, else students.grade; before the migration students.grade', where: 'app/api/analyze/route.ts gradeThen' }, async () => {
  const l = await learner('TC114', '2026-03-02T16:00');
  const post = async (body) => {
    const res = await analyzeRoute.POST(new NextRequest({ mode: 'text', studentId: l.studentId, ...body }));
    return l.db.tables.analysis_jobs.find((j) => j.id === res.body.job.id)?.report_grade;
  };
  l.at('2027-02-01T19:00');
  l.db.tables.enrolments.find((e) => e.academic_year === 2026).grade = 10;
  const enrolled = await post({ content: 'a', term: 'Term 4' });
  const enrolledAsked = await post({ content: 'b', term: 'Term 4', academicYear: 2026, reportGrade: 12 });
  l.db.tables.enrolments = [];
  const askedOnly = await post({ content: 'c', term: 'Term 4', academicYear: 2026, reportGrade: 12 });
  const fallback = await post({ content: 'd', term: 'Term 1' });
  const old = await learner('TC114b', '2026-03-02T16:00', 11, { missingSchema: true });
  old.at('2027-02-01T19:00');
  const res = await analyzeRoute.POST(new NextRequest({ mode: 'text', studentId: old.studentId, content: 'e', term: 'Term 4', reportGrade: 10 }));
  given(res.status === 202, 'queued before the migration');
  expect([enrolled, enrolledAsked, askedOnly, fallback], [10, 10, 12, 11], 'report_grade: enrolment 2026 (Gr 10), enrolment over asked, asked, students.grade');
});

tc('TC-115', { persona: 'P2', title: 'migration missing: the job is queued without academic_year/report_grade', where: 'app/api/analyze/route.ts withSchemaFallback' }, async () => {
  const l = await learner('TC115', '2026-03-02T16:00', 11, { missingSchema: true });
  const r = await l.upload('2026-10-20T19:00', { term: 'Term 3', marks: {} });
  expect([r.res.status, r.job?.academic_year, r.job?.report_grade], [202, undefined, undefined], 'job');
});

tc('TC-116', { persona: 'P1', title: 'the same file twice: duplicate, no new job', where: 'app/api/analyze/route.ts (fingerprint)' }, async () => {
  const l = await learner('TC116', '2026-03-02T16:00');
  l.db.files = { [`${l.userId}/a.pdf`]: 'same bytes', [`${l.userId}/b.pdf`]: 'same bytes' };
  l.at('2026-10-20T19:00');
  const one = await analyzeRoute.POST(new NextRequest({ mode: 'file', storagePath: `${l.userId}/a.pdf`, mimeType: 'application/pdf', term: 'Term 3', studentId: l.studentId }));
  const two = await analyzeRoute.POST(new NextRequest({ mode: 'file', storagePath: `${l.userId}/b.pdf`, mimeType: 'application/pdf', term: 'Term 2', studentId: l.studentId }));
  expect([one.status, two.body.duplicate, l.db.tables.analysis_jobs.length], [202, true, 1], 'uploads');
});

tc('TC-117', { persona: 'P2', date: '2027-01-20', title: 'a learner moved to Grade 12 in January can still file the Grade 11 Term 4 report', bug: 'B0', where: 'app/upload/page.tsx; components/DocumentUploader.tsx termOptions' }, async () => {
  const l = P2.learner;
  given(l.grade === 12, 'P2 is Grade 12');
  const r = await l.upload('2027-01-20T19:00', { term: 'Term 4', marks: { 'English Home Language': 50 }, file: 'P2 2026 T4 test' });
  expect([r.blocked ?? false, r.job?.academic_year, r.job?.report_grade], [false, 2026, 11], 'upload');
});

tc('TC-118', { persona: 'P2', title: 'migration missing in Term 4: the uploader should default to Term 3 (the report a Grade 10-11 needs), not Term 4', bug: 'B16', where: 'components/DocumentUploader.tsx default term' }, () => {
  new Learner('TC118').at('2026-10-20T19:00');
  expect(uploaderDefault({ matric: null, asked: null }), 'Term 3', 'default with no asked report');
});
