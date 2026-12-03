import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isMissingSchema, isMissingAlertKind, schemaState, withSchemaFallback, warnOnce } from '../lib/schema-guard.ts';
import { reportPromptState } from '../lib/school-progress.ts';
import { ACADEMIC_YEARS, TERMS } from '../lib/school-calendar.ts';

// Errors as Postgres and PostgREST return them while migration 20261203130000 is not applied.
const missingColumn = { code: 'PGRST204', message: "Could not find the 'academic_year' column of 'analysis_jobs' in the schema cache" };
const missingColumnPg = { code: '42703', message: 'column analysis_jobs.academic_year does not exist' };
const missingTable = { code: 'PGRST205', message: "Could not find the table 'public.enrolments' in the schema cache" };
const missingTablePg = { code: '42P01', message: 'relation "public.enrolments" does not exist' };
const missingFunction = { code: 'PGRST202', message: 'Could not find the function public.confirm_enrolment' };
const kindRejected = { code: '23514', message: 'new row for relation "learner_alerts" violates check constraint "learner_alerts_kind_check"' };
const rlsRejected = { code: '42501', message: 'new row violates row-level security policy' };

const day = (iso) => new Date(`${iso}T09:00:00`);
const silent = () => {};

test('missing tables, columns and functions are recognised; other errors are not', () => {
  for (const e of [missingColumn, missingColumnPg, missingTable, missingTablePg, missingFunction]) assert.equal(isMissingSchema(e), true, e.code);
  for (const e of [null, undefined, rlsRejected, kindRejected, { code: '23505', message: 'duplicate key' }]) assert.equal(isMissingSchema(e), false, String(e?.code));
});

test('a report_needed alert rejected by the old kind check counts as missing schema', () => {
  assert.equal(isMissingAlertKind(kindRejected), true);
  assert.equal(isMissingAlertKind({ code: '23514', message: 'violates check constraint "other_check"' }), false);
  assert.equal(isMissingAlertKind(missingTable), false);
});

test('analyze job insert, migration present: one insert with academic_year and report_grade', async () => {
  const rows = [];
  const result = await withSchemaFallback(async (withNew) => {
    rows.push(withNew);
    return { data: { id: 'job-1' }, error: null };
  }, { label: 'analysis_jobs', warn: silent });
  assert.deepEqual(rows, [true]);
  assert.equal(result.data.id, 'job-1');
  assert.equal(result.fellBack, false);
});

test('analyze job insert, migration missing: retried once without the new columns and succeeds', async () => {
  for (const error of [missingColumn, missingColumnPg]) {
    const rows = [];
    const warnings = [];
    const result = await withSchemaFallback(async (withNew) => {
      rows.push(withNew);
      return withNew ? { data: null, error } : { data: { id: 'job-2' }, error: null };
    }, { label: `analysis_jobs ${error.code}`, warn: (m) => warnings.push(m) });
    assert.deepEqual(rows, [true, false]);
    assert.equal(result.error, null);
    assert.equal(result.data.id, 'job-2');
    assert.equal(result.fellBack, true);
    assert.equal(warnings.length, 1);
  }
});

test('other insert errors are returned as they are, without a retry', async () => {
  const rows = [];
  const result = await withSchemaFallback(async (withNew) => { rows.push(withNew); return { data: null, error: rlsRejected }; }, { label: 'analysis_jobs', warn: silent });
  assert.deepEqual(rows, [true]);
  assert.equal(result.error, rlsRejected);
});

test('the server warning is logged once per key', () => {
  const seen = [];
  warnOnce('test-key', 'first', (m) => seen.push(m));
  warnOnce('test-key', 'second', (m) => seen.push(m));
  assert.deepEqual(seen, ['first']);
});

test('schemaState: missing when any read hits a missing table or column, ready when all succeed', () => {
  assert.equal(schemaState([{ error: null }, { error: missingTable }]), 'missing');
  assert.equal(schemaState([{ error: missingColumn }]), 'missing');
  assert.equal(schemaState([{ error: null }, { error: null }]), 'ready');
  assert.equal(schemaState([{ error: rlsRejected }]), 'error');
});

// --- Report prompt in both states --------------------------------------------------------

const rows = (overrides = {}) => ({
  enrolments: { data: [{ academic_year: 2026, grade: 10, passed: null, confirmed_at: '2026-12-01T00:00:00Z' }], error: null },
  jobs: { data: [], error: null },
  snoozes: { data: [], error: null },
  ...overrides,
});
const opts = { currentGrade: 10, today: day('2026-12-03'), years: ACADEMIC_YEARS, terms: TERMS };

// As lib/report-prompt.ts does: the reads decide the schema state, then the rows decide the prompt.
const state = (r) => reportPromptState(r, { ...opts, schema: schemaState([r.enrolments, r.jobs, r.snoozes]) });

test('report prompt, migration present: asks for the Term 3 report', () => {
  const s = state(rows());
  assert.equal(s.enabled, true);
  assert.equal(s.prompt?.term, 3);
});

test('report prompt, migration missing: disabled, no prompt, no alerts to close', () => {
  for (const missing of [
    rows({ enrolments: { data: null, error: missingTable } }),
    rows({ jobs: { data: null, error: missingColumn } }),
    rows({ snoozes: { data: null, error: missingTablePg } }),
  ]) {
    const s = state(missing);
    assert.equal(s.enabled, false);
    assert.equal(s.prompt, null);
    assert.deepEqual(s.uploaded, []);
  }
});

// --- Every new path goes through the guards ------------------------------------------------

test('analyze route retries the job insert without the new columns and falls back to the current grade', async () => {
  const route = await readFile('app/api/analyze/route.ts', 'utf8');
  assert.match(route, /withSchemaFallback\(/);
  assert.match(route, /isMissingSchema\(enrolmentError\)/);
});

test('report prompt, alerts, festive page and enrolment writes check for the migration', async () => {
  const [prompt, api, alerts, home, getReady, setup, rollover] = await Promise.all([
    'lib/report-prompt.ts', 'app/api/report-prompt/route.ts', 'app/api/alerts/route.ts', 'app/page.tsx', 'app/get-ready/page.tsx', 'app/setup/page.tsx', 'components/RolloverDialog.tsx',
  ].map((f) => readFile(f, 'utf8')));
  assert.match(prompt, /reportPromptState\(/);
  assert.match(api, /enabled/);
  assert.match(alerts, /isMissingAlertKind\(/);
  assert.match(home, /schoolYearReady/);
  assert.match(getReady, /enabled/);
  assert.match(setup, /isMissingSchema\(enrolError\)/);
  assert.match(rollover, /isMissingSchema\(/);
});
