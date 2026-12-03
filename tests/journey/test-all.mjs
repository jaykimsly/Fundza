/**
 * npm run test:journey — runs every catalogue case (tests/journey/cases/*.journey.mjs) and writes
 * tests/journey/output/summary.md (totals, failing cases, todo cases per owner question) from
 * output/results.jsonl. Exits non-zero when a case fails; CI runs `npm test`, not this.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'output');
const results = path.join(OUT, 'results.jsonl');
rmSync(results, { force: true });

const files = readdirSync(path.join(HERE, 'cases')).filter((f) => f.endsWith('.journey.mjs')).sort().map((f) => path.join('tests/journey/cases', f));
const run = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', './tests/journey/harness/register.mjs', '--test', '--test-reporter=dot', ...files], { stdio: 'inherit', cwd: path.join(HERE, '../..') });

const rows = existsSync(results) ? readFileSync(results, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
const catalogue = rows.filter((r) => r.id.startsWith('TC-')).sort((a, b) => a.id.localeCompare(b.id));
const extra = rows.filter((r) => !r.id.startsWith('TC-'));
const count = (s) => catalogue.filter((r) => r.status === s).length;
const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\n/g, ' ').slice(0, 400);
const lines = [
  '# Journey suite results',
  '',
  `Catalogue cases: ${catalogue.length} · passed ${count('pass')} · failed ${count('fail')} · todo ${count('todo')} · skipped ${count('skip')} · errors ${count('error')}`,
  '',
  '## Failing cases',
  '',
  '| ID | Persona | Date | Expected | Actual | Where | Bug |',
  '|---|---|---|---|---|---|---|',
  ...[...catalogue, ...extra].filter((r) => r.status === 'fail' || r.status === 'error').map((r) => `| ${r.id} | ${r.persona} | ${cell(r.date)} | ${cell(r.expected)} | ${cell(r.actual)} | ${cell(r.where)} | ${r.bug || 'new'} |`),
  '',
  '## Todo cases (owner questions)',
  '',
  '| ID | Question | Case | Observed |',
  '|---|---|---|---|',
  ...catalogue.filter((r) => r.status === 'todo').map((r) => `| ${r.id} | ${r.todo} | ${cell(r.title)} | ${cell(r.observed)} |`),
  '',
  '## Extra checks (not in the catalogue)',
  '',
  ...extra.map((r) => `- ${r.id} (${r.bug}): ${r.status} — ${r.title}`),
  '',
];
writeFileSync(path.join(OUT, 'summary.md'), lines.join('\n'));
console.log(`\n${lines[2]}\nExtra checks: ${extra.map((r) => `${r.id} ${r.status}`).join(', ')}\nSummary: tests/journey/output/summary.md`);
process.exit(run.status ?? 1);
