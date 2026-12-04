/**
 * Run code that lives inside a React component (not exported) exactly as written: the slice of the
 * source between two markers is read from the file, its TypeScript types are stripped with node's
 * own `stripTypeScriptTypes`, and it is evaluated with the component's inputs in scope. When the app
 * code changes, these evaluations change with it; when a marker disappears, the extraction throws so
 * the suite notices instead of testing stale logic.
 */
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)));

const cache = new Map();

/** Source of `file` from the line containing `start` up to and including the line containing `end`. */
/** `suffix` closes blocks the slice leaves open (e.g. a function body cut before its final brace). */
export function slice(file, start, end, { suffix = '' } = {}) {
  const key = `${file}\0${start}\0${end}\0${suffix}`;
  if (cache.has(key)) return cache.get(key);
  const lines = readFileSync(path.join(ROOT, file), 'utf8').split('\n');
  const from = lines.findIndex((l) => l.includes(start));
  const to = lines.findIndex((l, i) => i >= from && l.includes(end));
  if (from < 0 || to < 0) throw new Error(`${file}: markers not found (${start} … ${end}); update tests/journey/harness/source.mjs`);
  const text = `${lines.slice(from, to + 1).join('\n')}${suffix}`;
  const code = stripTypeScriptTypes(text, { mode: 'strip' });
  const out = { code, line: from + 1, endLine: to + 1 };
  cache.set(key, out);
  return out;
}

/** Evaluate a slice with `scope` as local variables and return the named locals it defines. */
export function evaluate(file, start, end, scope, results) {
  const { code } = slice(file, start, end);
  const names = Object.keys(scope);
  const fn = new Function(...names, `${code}\nreturn { ${results.join(', ')} };`);
  return fn(...names.map((n) => scope[n]));
}

/** The raw source between two markers (for checks on what a handler does, not for evaluation). */
export function rawSlice(file, start, end) {
  const lines = readFileSync(path.join(ROOT, file), 'utf8').split('\n');
  const from = lines.findIndex((l) => l.includes(start));
  const to = lines.findIndex((l, i) => i >= from && l.includes(end));
  if (from < 0 || to < 0) throw new Error(`${file}: markers not found (${start} … ${end})`);
  return lines.slice(from, to + 1).join('\n');
}
