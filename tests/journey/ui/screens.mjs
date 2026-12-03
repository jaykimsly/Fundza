/**
 * UI evidence: screenshots of the real app at 375 px for key moments of P1, P2 and P3.
 *
 *   NEXT_PUBLIC_SUPABASE_URL=http://supabase.journey.invalid NEXT_PUBLIC_SUPABASE_ANON_KEY=local \
 *     npx next dev --webpack -p 3417 &
 *   PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core/index.mjs npm run journey:screens
 *
 * The app runs locally and unchanged. The browser clock is faked to the moment (Playwright clock,
 * Africa/Johannesburg), and every request that would leave the machine is answered here instead:
 * Supabase REST/auth calls (to a `.invalid` host that cannot resolve) from the persona's in-memory
 * database, and the app's own /api/report-prompt, /api/exam-dates and /api/alerts from the real
 * route handlers run in this process at the same simulated time. Anything else not on localhost is
 * aborted. Screenshots go to tests/journey/output/screens/ (not committed).
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PERSONAS } from '../personas.mjs';
import { simulate } from '../simulate.mjs';
import { clientFor } from '../fakes/db.mjs';
import { RealDate } from '../harness/clock.mjs';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'output', 'screens');
mkdirSync(OUT, { recursive: true });
const BASE = process.env.JOURNEY_APP_URL || 'http://localhost:3417';
const SUPABASE = 'http://supabase.journey.invalid';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const alertsRoute = await import('@/app/api/alerts/route');

const prev = (iso) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); };

// Moments from the task, per persona; `page` defaults to the home page.
const MOMENTS = [
  { key: '01-signup-dec-2023', P1: '2023-12-15T20:00' },
  { key: '02-first-day-grade-10', P1: '2024-01-17T20:00', P2: '2024-01-20T20:00', P3: '2024-11-06T20:00' },
  { key: '03-mid-term-week', all: '2026-05-13T20:00' },
  { key: '04-public-holiday-in-term', all: '2026-04-27T20:00' },
  { key: '05-grade-10-exams-done', all: '2024-11-30T20:00' },
  { key: '06-festive-plan-2024', all: '2024-12-20T20:00', page: '/get-ready' },
  { key: '07-rollover-jan-2025', P1: '2025-01-15T07:00', P2: '2025-01-18T07:00', P3: '2025-01-15T07:00', rollover: 'ask' },
  { key: '08-subject-review-jan-2025', P1: '2025-01-15T07:00', P2: '2025-01-18T07:00', P3: '2025-01-15T07:00', rollover: 'subjects' },
  { key: '09-grade-12-trials', all: '2026-08-20T20:00' },
  { key: '10-last-nsc-paper', P1: '2026-11-26T20:00', P2: '2026-11-26T20:00', P3: '2026-11-20T20:00' },
  { key: '11-results-pending', all: '2026-12-03T20:00' },
  { key: '12-results-out', all: '2027-01-12T20:00' },
  { key: '13-progress-month-grid', P1: '2026-11-30T20:00', page: '/progress' },
];

/** PostgREST request → the in-memory database (the same engine the simulator uses). */
function postgrest(db, url, method, headers, body) {
  const u = new URL(url);
  const client = clientFor(db);
  const rpc = /^\/rest\/v1\/rpc\/(\w+)/.exec(u.pathname);
  if (rpc) return client.rpc(rpc[1], body ? JSON.parse(body) : {}).then((r) => (r.error ? { status: 400, json: r.error } : { status: 200, json: r.data }));
  const table = /^\/rest\/v1\/(\w+)/.exec(u.pathname)?.[1];
  if (method !== 'GET') return Promise.resolve({ status: 201, json: [] });
  const q = client.from(table).select(u.searchParams.get('select') || '*');
  for (const [k, v] of u.searchParams) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    const [neg, op, ...rest] = v.startsWith('not.') ? [true, ...v.slice(4).split('.')] : [false, ...v.split('.')];
    const val = rest.join('.');
    const same = (a) => String(a) === val;
    const test = {
      eq: (r) => same(r[k]), neq: (r) => !same(r[k]), is: (r) => (val === 'null' ? r[k] == null : String(r[k]) === val),
      gte: (r) => String(r[k]) >= val, lte: (r) => String(r[k]) <= val, gt: (r) => String(r[k]) > val, lt: (r) => String(r[k]) < val,
      in: (r) => val.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')).includes(String(r[k])),
    }[op] || (() => true);
    q.filters.push(neg ? (r) => !test(r) : test);
  }
  for (const o of (u.searchParams.get('order') || '').split(',').filter(Boolean)) {
    const [c, dir, nulls] = o.split('.');
    q.order(c, { ascending: dir !== 'desc', nullsFirst: nulls ? nulls === 'nullsfirst' : undefined });
  }
  if (u.searchParams.get('limit')) q.limit(Number(u.searchParams.get('limit')));
  const { data } = q.run();
  if (/vnd\.pgrst\.object/.test(headers.accept || '')) return Promise.resolve(data.length ? { status: 200, json: data[0] } : { status: 406, json: { code: 'PGRST116', message: 'no rows' } });
  return Promise.resolve({ status: 200, json: data });
}

const b64url = (s) => Buffer.from(s).toString('base64url');

async function shoot(browser, persona, moment, when) {
  const date = when.slice(0, 10);
  const { learner } = await simulate(persona, { to: moment.rollover ? prev(date) : date });
  if (!learner.student) return { file: null, note: `${persona.id} has no account on ${date}` };
  learner.at(when);
  if (moment.rollover === 'subjects') {
    const answer = persona.rollover[learner.rolloverState()?.year];
    if (!answer) return { file: null, note: `${persona.id}: no rollover on ${date}` };
    await learner.rollover(when, { ...answer, stopAfterAnswer: true });
  }
  const db = learner.db;
  db.tables.legal_documents = ['terms', 'privacy', 'copyright', 'legal'].map((t) => ({ document_type: t, version: '1', required: true }));
  db.tables.legal_acceptances = ['terms', 'privacy', 'copyright', 'legal'].map((t) => ({ user_id: learner.userId, document_type: t, document_version: '1' }));
  const user = { id: learner.userId, aud: 'authenticated', role: 'authenticated', email: db.authUser.email, app_metadata: {}, user_metadata: {} };
  const exp = Math.floor(new Date('2035-01-01').getTime() / 1000);
  const jwt = `${b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ sub: user.id, role: 'authenticated', aud: 'authenticated', exp }))}.sig`;
  const session = { access_token: jwt, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'local', user };

  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, timezoneId: 'Africa/Johannesburg', locale: 'en-ZA' });
  await context.addCookies([{ name: 'sb-supabase-auth-token', value: `base64-${b64url(JSON.stringify(session))}`, url: BASE }]);
  const page = await context.newPage();
  // The harness replaces the global Date in this process, which breaks Playwright's clock: install it
  // with the real Date in place.
  const time = new Date(when).getTime();
  const sim = globalThis.Date;
  globalThis.Date = RealDate;
  try { await page.clock.install({ time }); } finally { globalThis.Date = sim; }
  // The persona's festive switches (kept in the browser's localStorage by the app).
  const prefsKey = `fundza_festive_${learner.studentId}`;
  const prefs = globalThis.localStorage.getItem(prefsKey);
  if (prefs) await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [prefsKey, prefs]);
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    learner.at(when);
    if (url.startsWith(SUPABASE)) {
      if (url.includes('/auth/v1/user')) return route.fulfill({ status: 200, json: user });
      if (url.includes('/auth/v1/')) return route.fulfill({ status: 200, json: session });
      if (url.includes('/rest/v1/')) { const r = await postgrest(db, url, req.method(), req.headers(), req.postData()); return route.fulfill({ status: r.status, json: r.json }); }
      return route.fulfill({ status: 404, json: {} });
    }
    if (url.startsWith(`${BASE}/api/report-prompt`)) return route.fulfill({ status: 200, json: await learner.reportPromptApi() });
    if (url.startsWith(`${BASE}/api/exam-dates`)) return route.fulfill({ status: 200, json: await learner.examDates() });
    if (url.startsWith(`${BASE}/api/alerts`)) { learner.activate(); const r = await alertsRoute.GET(); return route.fulfill({ status: r.status, json: r.body }); }
    if (url.startsWith(BASE) || url.startsWith('data:')) return route.continue();
    return route.abort();
  });
  await page.goto(`${BASE}${moment.page || '/'}`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForFunction(() => !document.querySelector('.fd-app-loader, [aria-busy="true"]'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  if (process.env.JOURNEY_DEBUG) console.log('browser clock', await page.evaluate(() => new Date().toString()));
  const file = path.join(OUT, `${persona.id}-${moment.key}-${date}.png`);
  await page.screenshot({ path: file, fullPage: true });
  await context.close();
  return { file };
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const only = process.argv.slice(2);
const results = [];
for (const moment of MOMENTS) {
  if (only.length && !only.some((o) => moment.key.startsWith(o))) continue;
  for (const p of PERSONAS.filter((x) => ['P1', 'P2', 'P3'].includes(x.id))) {
    const when = moment[p.id] || moment.all;
    if (!when) continue;
    try {
      const r = await shoot(browser, p, moment, when);
      results.push(r);
      console.log(r.file ? path.relative(process.cwd(), r.file) : `skipped: ${r.note}`);
    } catch (e) {
      console.log(`failed: ${p.id} ${moment.key}: ${e.message.split('\n')[0]}`);
    }
  }
}
await browser.close();
