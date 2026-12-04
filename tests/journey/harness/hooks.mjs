/**
 * Module hooks for the journey suite: resolve the app's `@/` alias and extensionless imports, load
 * .tsx through the TypeScript compiler (node strips types from .ts but cannot read JSX), and swap
 * the modules that would reach a network service for local fakes:
 *
 * - `@/lib/supabase`, `@/lib/supabase-server`, `@/lib/supabase-admin` → the in-memory database
 *   (tests/journey/fakes/db.mjs). Nothing here can reach a remote Supabase project.
 * - `@/lib/report-analysis-worker` → a stub (the real worker calls AI providers).
 * - `next/server`, `next/link`, `next/navigation` → small stand-ins (framework, not app logic).
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const FAKES = path.join(ROOT, 'tests/journey/fakes');

const SWAPS = {
  '@/lib/supabase': 'supabase-browser.mjs',
  '@/lib/supabase-server': 'supabase-server.mjs',
  '@/lib/supabase-admin': 'supabase-admin.mjs',
  '@/lib/report-analysis-worker': 'analysis-worker.mjs',
  'next/server': 'next-server.mjs',
  'next/link': 'next-link.mjs',
  'next/navigation': 'next-navigation.mjs',
};

const EXTENSIONS = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'];

function firstFile(base) {
  for (const ext of EXTENSIONS) {
    const file = base + ext;
    if (existsSync(file) && !file.endsWith(path.sep) && (ext !== '' || /\.[cm]?[jt]sx?$/.test(file))) return file;
  }
  return null;
}

export function resolve(specifier, context, next) {
  if (SWAPS[specifier]) return { url: pathToFileURL(path.join(FAKES, SWAPS[specifier])).href, shortCircuit: true };
  if (specifier.startsWith('@/')) {
    const file = firstFile(path.join(ROOT, specifier.slice(2)));
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parent = fileURLToPath(context.parentURL);
    if (/\.(ts|tsx)$/.test(parent)) {
      const file = firstFile(path.resolve(path.dirname(parent), specifier));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
  }
  return next(specifier, context);
}

let ts;
export function load(url, context, next) {
  if (url.startsWith('file:') && url.endsWith('.tsx')) {
    ts ??= createRequire(import.meta.url)('typescript');
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const out = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, verbatimModuleSyntax: false, isolatedModules: true },
    });
    return { format: 'module', source: out.outputText, shortCircuit: true };
  }
  // The app's .ts files are ES modules; say so instead of letting node guess per file.
  if (url.startsWith('file:') && url.endsWith('.ts') && !url.includes('/node_modules/')) return next(url, { ...context, format: 'module-typescript' });
  return next(url, context);
}
