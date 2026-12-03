// Catalogue 6.5: alerts. TC-120 … TC-131.
import { tc, expect, given } from './tc.mjs';
import { timeline, row } from '../simulate.mjs';
import { Learner } from '../harness/learner.mjs';
import { dbAvailable, psqlTry, SEED, STUDENT_A } from '../db/local-db.mjs';

const { reportAlertDrafts } = await import('@/lib/report-prompt');
const { buildAlerts } = await import('@/lib/alerts');
const P1 = await timeline('P1');
const P2 = await timeline('P2');
const E2 = await timeline('E2');
const alert = (tl, key) => tl.learner.db.tables.learner_alerts.find((a) => a.dedupe_key === key);
const SUBJECTS7 = ['English Home Language', 'isiZulu First Additional Language', 'Life Orientation', 'Mathematics', 'Physical Sciences', 'Geography', 'Life Sciences'];
const prompt = (term, extra = {}) => ({ academicYear: 2026, term, grade: 11, reason: term === 3 ? 'term3_now' : 'term4_after_close', closingDay: '2026-12-09', snoozedUntil: null, verified: true, ...extra });

tc('TC-120', { persona: 'P2', date: '2026-10-06, 2026-12-09', title: 'Term 3 prompt: report:2026:t3 now, and a closing-day Term 4 reminder (0040)', where: 'lib/report-prompt.ts:reportAlertDrafts' }, () => {
  expect(row(P2, '2026-10-06').alertsCreated.includes('report:2026:t3'), true, 'P2-89 Term 3 alert');
  expect(alert(P2, 'report:2026:t3')?.link, '/upload', 'link');
  const reminder = alert(P2, 'report:2026:t4');
  expect([row(P2, '2026-12-09').alertsCreated.includes('report:2026:t4'), reminder?.title], [true, 'School closes today: upload your Term 4 report'], 'closing-day reminder');
});

tc('TC-121', { persona: 'P1', date: '2025-12-10', bug: 'B2', title: 'a learner who uploaded Term 3 early still gets the closing-day Term 4 reminder', where: 'lib/report-prompt.ts:reportAlertDrafts' }, () => {
  expect([row(P1, '2025-12-10').alertsCreated.includes('report:2025:t4'), alert(P1, 'report:2025:t4')?.title], [true, 'School closes today: upload your Term 4 report'], 'P1 closing day 2025');
});

tc('TC-122', { persona: 'P2', date: '2026-12-10', title: 'Term 4 prompt after closing day: one alert "Upload your 2026 Term 4 report"', where: 'lib/report-prompt.ts:reportAlertDrafts' }, () => {
  const d = reportAlertDrafts({ prompt: prompt(4), expiredSnooze: null }, new Date('2026-12-10T19:00:00'));
  expect(d.map((x) => [x.dedupe_key, x.title]), [['report:2026:t4', 'Upload your 2026 Term 4 report']], 'drafts');
});

tc('TC-123', { persona: 'P2', date: '2024-10-01 … 05', title: 'snoozed: no drafts; after it runs out a new key …:after-<end>', where: 'lib/report-prompt.ts:reportAlertDrafts' }, () => {
  expect(reportAlertDrafts({ prompt: prompt(3, { snoozedUntil: '2026-11-27T17:00:00Z' }), expiredSnooze: null }), [], 'while snoozed');
  const keys = P2.learner.db.tables.learner_alerts.map((a) => a.dedupe_key);
  expect(['report:2024:t3:after-2024-10-04', 'report:2026:t4:after-2026-12-18'].map((k) => keys.includes(k)), [true, true], 'after-snooze keys');
});

tc('TC-124', { persona: 'all', title: 'unverified dates: Term 3 and Term 4 alert bodies both say "(dates provisional)"', bug: 'B16', where: 'lib/report-prompt.ts:reportAlertDrafts' }, () => {
  const now = new Date('2026-12-15T19:00:00');
  const t3 = reportAlertDrafts({ prompt: prompt(3, { verified: false }), expiredSnooze: null }, now)[0].body;
  const t4 = reportAlertDrafts({ prompt: prompt(4, { verified: false }), expiredSnooze: null }, now)[0].body;
  expect([t3.includes('(dates provisional)'), t4.includes('(dates provisional)')], [true, true], 'bodies');
});

tc('TC-125', { persona: 'P2', date: '2024-12-17', title: 'after an upload, unread report alerts of that period are marked read', where: 'lib/report-prompt.ts:closeUploadedReportAlerts' }, () => {
  const open = P2.learner.db.tables.learner_alerts.filter((a) => a.dedupe_key.startsWith('report:2024:t4') && !a.read_at);
  expect(open.map((a) => a.dedupe_key), [], 'unread 2024 Term 4 alerts');
});

tc('TC-126', { persona: 'P2', title: 'the same draft on the next visit is not duplicated (unique student_id, dedupe_key)', where: 'app/api/alerts/route.ts:GET; learner_alerts unique key' }, () => {
  const keys = P2.learner.db.tables.learner_alerts.map((a) => a.dedupe_key);
  expect(keys.length, new Set(keys).size, 'alert rows vs distinct keys');
  if (dbAvailable) {
    const r = psqlTry(`${SEED} insert into public.learner_alerts (student_id, kind, title, body, dedupe_key) values ('${STUDENT_A}', 'report_needed', 't', 'b', 'report:2026:t3');
      insert into public.learner_alerts (student_id, kind, title, body, dedupe_key) values ('${STUDENT_A}', 'report_needed', 't', 'b', 'report:2026:t3') on conflict (student_id, dedupe_key) do nothing;
      select count(*) from public.learner_alerts`);
    expect(r.out.split('\n').pop(), '1', 'local Postgres rows after a repeated insert');
  }
});

tc('TC-127', { persona: 'all', date: '2026-10-20', title: 'report_needed rejected (old kind check): exam alerts still written, one warning', where: 'app/api/alerts/route.ts:GET' }, async () => {
  const l = new Learner('TC127');
  await l.signUp('2026-03-02T16:00', { grade: 11, subjects: SUBJECTS7 });
  l.db.rejectReportKind = true;
  const warnings = [];
  const warn = console.warn;
  console.warn = (m) => warnings.push(String(m));
  try {
    const v = await l.visit('2026-10-20T19:00');
    await l.visit('2026-10-21T19:00');
    expect([v.status, v.created.includes('window:year-end-2026'), v.created.some((k) => k.startsWith('report:'))], [200, true, false], 'alerts');
  } finally { console.warn = warn; }
  expect(warnings.filter((w) => w.includes('report alerts are off')).length, 1, 'warnings');
});

tc('TC-128', { persona: 'E2', date: '2026-09-29', title: 'NSC window 14 days ahead: window:nsc-2026 "NSC exams start in 14 days"', where: 'lib/alerts.ts:buildAlerts' }, () => {
  expect([row(E2, '2026-09-29').alertsCreated.includes('window:nsc-2026'), alert(E2, 'window:nsc-2026')?.title], [true, 'NSC exams start in 14 days'], 'E2-03');
});

tc('TC-129', { persona: 'E2', title: 'own paper 0-3 days ahead: paper:<id> "<subject> <paper> today/tomorrow/in N days"', where: 'lib/alerts.ts:buildAlerts' }, () => {
  const papers = E2.learner.db.tables.learner_alerts.filter((a) => a.kind === 'exam_soon');
  given(papers.length > 0, 'paper alerts');
  expect(papers.every((a) => /^paper:/.test(a.dedupe_key) && / (today|tomorrow|in [23] days)$/.test(a.title)), true, papers.map((a) => a.title).join('; '));
});

tc('TC-130', { persona: 'E2', title: 'planned rewrite: registration alert within 90 days, paper alert within 14 days', where: 'lib/alerts.ts:buildAlerts' }, async () => {
  const l = E2.learner;
  const history = l.db.tables.subjects_catalog.find((c) => c.name === 'History' && c.grade_id === 'grade-12');
  l.db.tables.learner_rewrites.push({ id: 'rw1', student_id: l.studentId, subject_id: history.id, window_id: 'supp-2027', status: 'planned' });
  l.at('2027-03-01T10:00');
  const learner = { studentId: l.studentId, grade: 12, province: 'Gauteng', district: null, subjects: l.subjectRows().map((r) => ({ id: r.subject_id, name: r.subjects_catalog.name })) };
  const reg = await buildAlerts(l.client, learner, new Date('2027-03-01T10:00:00'));
  l.at('2027-05-01T10:00');
  const paper = await buildAlerts(l.client, learner, new Date('2027-05-01T10:00:00'));
  expect([reg.some((d) => d.dedupe_key === 'rewrite-reg:rw1'), paper.some((d) => d.dedupe_key === 'rewrite-paper:supp27-hist-2')], [true, true], 'rewrite alerts');
});

tc('TC-131', { persona: 'E5', date: '2027-03-20', title: 'once Fundza stops asking (after Term 1), its report alerts no longer stay unread', bug: 'B11', where: 'lib/report-prompt.ts:closeUploadedReportAlerts (only on upload)' }, async () => {
  const E5 = await timeline('E5');
  const l = E5.learner;
  await l.visit('2027-03-22T19:00');
  const open = l.db.tables.learner_alerts.filter((a) => a.kind === 'report_needed' && !a.read_at).map((a) => a.dedupe_key);
  expect(open, [], 'unread report alerts on 22 Mar 2027');
});
