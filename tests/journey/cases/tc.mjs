/**
 * One catalogue test case (docs/testing/learner-journey-scenarios.md section 6) as a node test.
 * The assertion states the CORRECT behaviour (decisions 0039/0040/0045 and the catalogue), so a
 * failure is a finding. Every outcome is also appended to output/results.jsonl, which report.mjs
 * turns into tests/journey/REPORT.md tables.
 *
 * meta: { persona, date, where: 'file:function', bug: 'B0'…'B17', todo: 'Q1'…'Q12', title }
 */
import test from 'node:test';
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, inspect } from 'node:util';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'output');
mkdirSync(OUT, { recursive: true });

const show = (v) => (typeof v === 'string' ? v : inspect(v, { depth: 4, breakLength: Infinity }));

/** Thrown by expect(): carries what the catalogue expects and what the code produced. */
class Finding extends Error {
  constructor(label, expected, actual) {
    super(`${label}: expected ${show(expected)}, actual ${show(actual)}`);
    Object.assign(this, { label, expected, actual });
  }
}

/** Deep-equal check that records the expected and actual values of a finding. */
export function expect(actual, expected, label = 'value') {
  if (!isDeepStrictEqual(actual, expected)) throw new Finding(label, expected, actual);
}

/** A precondition the simulator relies on (not a finding): fails loudly as a harness error. */
export function given(cond, message) {
  if (!cond) throw new Error(`harness: ${message}`);
}

function record(entry) {
  appendFileSync(path.join(OUT, 'results.jsonl'), `${JSON.stringify(entry)}\n`);
}

export function tc(id, meta, fn) {
  const name = `${id} [${meta.persona}] ${meta.title}`;
  const base = { id, persona: meta.persona, date: meta.date ?? '', where: meta.where ?? '', bug: meta.bug ?? '', todo: meta.todo ?? '', title: meta.title };
  const opts = meta.todo ? { todo: `owner question ${meta.todo}` } : meta.skip ? { skip: meta.skip } : {};
  test(name, opts, async (t) => {
    try {
      await fn(t);
      record({ ...base, status: meta.todo ? 'todo' : 'pass', observed: meta.todo ? 'matches the assumed answer' : '' });
    } catch (e) {
      if (meta.todo) {
        record({ ...base, status: 'todo', observed: e instanceof Finding ? `${e.label}: actual ${show(e.actual)} (assumed ${show(e.expected)})` : String(e.message) });
        throw e;
      }
      record({ ...base, status: e instanceof Finding ? 'fail' : 'error', expected: e instanceof Finding ? `${e.label}: ${show(e.expected)}` : '', actual: e instanceof Finding ? show(e.actual) : String(e.stack || e) });
      throw e;
    }
  });
  if (meta.skip) record({ ...base, status: 'skip', actual: meta.skip });
}
