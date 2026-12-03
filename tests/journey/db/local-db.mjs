/**
 * The throwaway LOCAL Postgres (Supabase image) for the cases that need real SQL: RLS, grants, the
 * enrolment RPCs, unique keys and the migration backfills. tests/journey/db/setup.sh starts it and
 * applies every migration. Only `docker exec` into that local container is used; there is no
 * connection string here, so nothing can reach a remote database.
 */
import { execFileSync } from 'node:child_process';

export const CONTAINER = process.env.JOURNEY_PG_CONTAINER || 'journey-pg';

function ready() {
  try {
    return execFileSync('docker', ['exec', CONTAINER, 'psql', '-U', 'postgres', '-h', '127.0.0.1', '-At', '-c', "select to_regclass('public.enrolments') is not null"], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === 't';
  } catch {
    return false;
  }
}

export const dbAvailable = ready();

/** Run SQL as postgres in a transaction that is always rolled back; returns stdout (-At format). */
export function psql(sql, { commit = false } = {}) {
  const script = `\\set ON_ERROR_STOP on\nbegin;\n${sql};\n${commit ? 'commit' : 'rollback'};\n`;
  return execFileSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-h', '127.0.0.1', '-At', '-q'], { input: script, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}

/** Like psql, but returns { out, error } instead of throwing on an SQL error. */
export function psqlTry(sql) {
  try {
    return { out: psql(sql), error: null };
  } catch (e) {
    return { out: String(e.stdout || '').trim(), error: String(e.stderr || e.message).trim() };
  }
}

export const USER_A = '00000000-0000-4000-8000-00000000000a';
export const USER_B = '00000000-0000-4000-8000-00000000000b';
export const STUDENT_A = '10000000-0000-4000-8000-00000000000a';
export const STUDENT_B = '10000000-0000-4000-8000-00000000000b';

/** Grades 10-12 with two subjects each, and two learners: A (Grade 11, joined 2026-02-01) and B. */
export const SEED = `
insert into auth.users (id, email) values ('${USER_A}', 'a@example.test'), ('${USER_B}', 'b@example.test');
insert into public.grades (id, grade_number) values
  ('20000000-0000-4000-8000-000000000010', 10), ('20000000-0000-4000-8000-000000000011', 11), ('20000000-0000-4000-8000-000000000012', 12);
insert into public.subjects_catalog (id, name, code, grade_id) values
  ('30000000-0000-4000-8000-000000001001', 'English Home Language', 'ENG_HL', '20000000-0000-4000-8000-000000000010'),
  ('30000000-0000-4000-8000-000000001101', 'English Home Language', 'ENG_HL', '20000000-0000-4000-8000-000000000011'),
  ('30000000-0000-4000-8000-000000001102', 'Mathematics', 'MATH', '20000000-0000-4000-8000-000000000011'),
  ('30000000-0000-4000-8000-000000001201', 'English Home Language', 'ENG_HL', '20000000-0000-4000-8000-000000000012'),
  ('30000000-0000-4000-8000-000000001202', 'Mathematics', 'MATH', '20000000-0000-4000-8000-000000000012');
insert into public.students (id, auth_user_id, full_name, grade, grade_id, created_at) values
  ('${STUDENT_A}', '${USER_A}', 'Learner A', 11, '20000000-0000-4000-8000-000000000011', '2026-02-01T08:00:00Z'),
  ('${STUDENT_B}', '${USER_B}', 'Learner B', 11, '20000000-0000-4000-8000-000000000011', '2026-02-01T08:00:00Z');
`;

/** Act as a signed-in learner (role authenticated, auth.uid() = user) for the rest of the transaction. */
export const as = (user) => `set local role authenticated; select set_config('request.jwt.claim.sub', '${user}', true);`;
export const asAnon = `set local role anon; select set_config('request.jwt.claim.sub', '', true);`;
