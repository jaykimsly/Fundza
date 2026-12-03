/**
 * Running before migration 20261203130000 (enrolments, report snoozes, analysis_jobs.academic_year /
 * report_grade, the report_needed alert kind) is applied. Previews share the production database, so
 * every new path checks for these errors and switches its feature off quietly instead of failing.
 * No imports, so node --test can load this file directly.
 */

type DbError = { code?: string | null; message?: string | null } | null | undefined;

/** Postgres undefined_column / undefined_table / undefined_function and PostgREST's schema-cache misses. */
const MISSING_SCHEMA_CODES = new Set(['42703', '42P01', '42883', 'PGRST204', 'PGRST205', 'PGRST202']);

export function isMissingSchema(error: DbError): boolean {
  return !!error?.code && MISSING_SCHEMA_CODES.has(error.code);
}

/** A report_needed alert rejected by the learner_alerts kind check from before the migration. */
export function isMissingAlertKind(error: DbError): boolean {
  return error?.code === '23514' && /learner_alerts_kind_check/.test(error.message || '');
}

const warned = new Set<string>();

/** Log a server warning once per process for each key. */
export function warnOnce(key: string, message: string, warn: (message: string) => void = console.warn) {
  if (warned.has(key)) return;
  warned.add(key);
  warn(message);
}

export const MIGRATION_MISSING = 'migration 20261203130000 is not applied';

/**
 * Run a write with the new columns, and once more without them if the database does not have them
 * yet. `run(true)` includes the new columns, `run(false)` leaves them out.
 */
export async function withSchemaFallback<T extends { error: DbError }>(
  run: (withNew: boolean) => PromiseLike<T>,
  { label, warn }: { label: string; warn?: (message: string) => void },
): Promise<T & { fellBack: boolean }> {
  const first = await run(true);
  if (!isMissingSchema(first.error)) return { ...first, fellBack: false };
  warnOnce(`fallback:${label}`, `${label}: ${MIGRATION_MISSING}; writing without the new columns`, warn);
  return { ...(await run(false)), fellBack: true };
}

/** Whether a set of reads found the migration: any missing table or column means it is not applied. */
export function schemaState(results: Array<{ error: DbError }>): 'ready' | 'missing' | 'error' {
  if (results.some((r) => isMissingSchema(r.error))) return 'missing';
  return results.some((r) => r.error) ? 'error' : 'ready';
}
