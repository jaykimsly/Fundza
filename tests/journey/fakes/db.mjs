/**
 * In-memory stand-in for the Supabase client, used by the journey simulator in place of
 * `@/lib/supabase*` (see harness/hooks.mjs). It behaves like the PostgREST queries the code under
 * test sends: select with one level of embedded relations, eq/neq/is/in/like/gte/lte/gt/lt, order,
 * limit/range (capped at max_rows), maybeSingle/single, insert/upsert (onConflict, ignoreDuplicates)/update/delete, and the
 * two enrolment RPCs.
 *
 * Differences from the real database, on purpose:
 * - No RLS: every query is already filtered by student_id in the code under test, and the signed-in
 *   learner is the only learner in a persona's database. RLS and grants are checked separately on a
 *   throwaway local Postgres (tests/journey/db).
 * - `confirm_enrolment`, `answer_rollover`, `withdraw_rollover_answer` and `answer_missed_year` are
 *   JavaScript mirrors of the SQL functions in migrations 20261203130000, 20261203160000 and
 *   20261203170000 (same checks, same error codes). The SQL itself runs in tests/journey/db.
 * - Unique keys come from the migrations (enrolments pk, report_prompt_snoozes pk, learner_alerts
 *   (student_id, dedupe_key)).
 */
import { randomUUID } from 'node:crypto';

const RELATIONS = {
  subjects_catalog: { fk: 'subject_id', table: 'subjects_catalog' },
  topics: { fk: 'topic_id', table: 'topics' },
  grades: { fk: 'grade_id', table: 'grades' },
  schools: { fk: 'school_id', table: 'schools' },
  assessment_windows: { fk: 'window_id', table: 'assessment_windows' },
};

const PRIMARY_KEYS = {
  enrolments: ['student_id', 'academic_year'],
  enrolment_subjects: ['student_id', 'academic_year', 'subject_id'],
  report_prompt_snoozes: ['student_id', 'academic_year', 'term'],
  student_subjects: ['student_id', 'subject_id'],
  learner_alerts: ['student_id', 'dedupe_key'],
  students: ['id'],
};

export function createDb(seed = {}) {
  const tables = {};
  for (const [name, rows] of Object.entries(seed)) tables[name] = rows.map((r) => ({ ...r }));
  return { tables, authUser: null, log: [] };
}

/** max_rows in supabase/config.toml (lib/quest.ts API_MAX_ROWS). */
const MAX_ROWS = 1000;

const rowsOf = (db, table) => (db.tables[table] ??= []);

/** Split "a, b, rel(x, y)" at top-level commas. */
function splitColumns(select) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of select) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function project(db, row, select) {
  if (!select || select.trim() === '*') return { ...row };
  const out = {};
  for (const col of splitColumns(select)) {
    const m = /^(\w+)\((.*)\)$/.exec(col);
    if (m) {
      const rel = RELATIONS[m[1]];
      const target = rel ? rowsOf(db, rel.table).find((r) => r.id === row[rel.fk]) : null;
      out[m[1]] = target ? project(db, target, m[2]) : null;
    } else if (col === '*') Object.assign(out, row);
    else out[col] = row[col];
  }
  return out;
}

function withEmbeds(db, row, select) {
  // `*, rel(cols)` keeps every column and adds the relations.
  if (!select) return { ...row };
  const cols = splitColumns(select);
  const base = cols.includes('*') ? { ...row } : {};
  return { ...base, ...project(db, row, cols.filter((c) => c !== '*').join(', ')) };
}

const likeToRegex = (pattern) => new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.')}$`);
const cmp = (a, b) => (a === b ? 0 : a === null || a === undefined ? 1 : b === null || b === undefined ? -1 : a < b ? -1 : 1);

class Query {
  constructor(db, table) {
    this.db = db;
    this.table = table;
    this.filters = [];
    this.orders = [];
    this.limitN = null;
    this.mode = 'select';
    this.selectCols = '*';
    this.returning = null;
    this.singleMode = null;
  }

  select(cols = '*') { if (this.mode === 'select') this.selectCols = cols; else this.returning = cols; return this; }
  eq(c, v) { this.filters.push((r) => r[c] === v); return this; }
  neq(c, v) { this.filters.push((r) => r[c] !== v); return this; }
  is(c, v) { this.filters.push((r) => (v === null ? r[c] === null || r[c] === undefined : r[c] === v)); return this; }
  not(c, op, v) {
    if (op === 'like') { const re = likeToRegex(v); this.filters.push((r) => !re.test(String(r[c] ?? ''))); return this; }
    if (op !== 'is') throw new Error(`fake db: not(${op})`);
    this.filters.push((r) => (v === null ? r[c] !== null && r[c] !== undefined : r[c] !== v));
    return this;
  }
  in(c, vs) { this.filters.push((r) => vs.includes(r[c])); return this; }
  like(c, p) { const re = likeToRegex(p); this.filters.push((r) => re.test(String(r[c] ?? ''))); return this; }
  gte(c, v) { this.filters.push((r) => r[c] >= v); return this; }
  lte(c, v) { this.filters.push((r) => r[c] <= v); return this; }
  gt(c, v) { this.filters.push((r) => r[c] > v); return this; }
  lt(c, v) { this.filters.push((r) => r[c] < v); return this; }
  order(c, { ascending = true, nullsFirst } = {}) { this.orders.push({ c, ascending, nullsFirst: nullsFirst ?? !ascending }); return this; }
  limit(n) { this.limitN = n; return this; }
  range(from, to) { this.rangeFrom = from; this.limitN = to - from + 1; return this; }
  maybeSingle() { this.singleMode = 'maybe'; return this; }
  single() { this.singleMode = 'single'; return this; }

  insert(rows) { this.mode = 'insert'; this.payload = [].concat(rows); return this; }
  upsert(rows, { onConflict, ignoreDuplicates = false } = {}) {
    this.mode = 'upsert';
    this.payload = [].concat(rows);
    this.conflict = onConflict ? onConflict.split(',').map((s) => s.trim()) : PRIMARY_KEYS[this.table] || ['id'];
    this.ignoreDuplicates = ignoreDuplicates;
    return this;
  }
  update(values) { this.mode = 'update'; this.payload = values; return this; }
  delete() { this.mode = 'delete'; return this; }

  matching() {
    return rowsOf(this.db, this.table).filter((r) => this.filters.every((f) => f(r)));
  }

  run() {
    const { db, table } = this;
    // Before migration 20261203130000: its tables, columns and the report_needed alert kind are missing.
    if (db.missingSchema) {
      if (['enrolments', 'enrolment_subjects', 'report_prompt_snoozes'].includes(table)) return { data: null, error: { code: '42P01', message: `relation "public.${table}" does not exist` } };
      const cols = `${this.selectCols} ${this.returning || ''} ${JSON.stringify(this.payload || '')}`;
      if (table === 'analysis_jobs' && /academic_year|report_grade/.test(this.mode === 'select' ? this.selectCols : JSON.stringify(this.payload || ''))) return { data: null, error: { code: '42703', message: 'column analysis_jobs.academic_year does not exist' } };
      if (table === 'learner_alerts' && this.mode !== 'select' && /report_needed/.test(cols)) return { data: null, error: { code: '23514', message: 'new row for relation "learner_alerts" violates check constraint "learner_alerts_kind_check"' } };
    }
    // A database where only the learner_alerts kind check is old (report_needed rejected).
    if (db.rejectReportKind && table === 'learner_alerts' && this.mode !== 'select' && /report_needed/.test(JSON.stringify(this.payload || ''))) {
      return { data: null, error: { code: '23514', message: 'new row for relation "learner_alerts" violates check constraint "learner_alerts_kind_check"' } };
    }
    const rows = rowsOf(db, table);
    let result;
    if (this.mode === 'select') {
      let out = this.matching();
      for (const o of [...this.orders].reverse()) {
        out = [...out].sort((a, b) => {
          const av = a[o.c];
          const bv = b[o.c];
          if (av == null || bv == null) return av == null && bv == null ? 0 : (av == null) === o.nullsFirst ? -1 : 1;
          return o.ascending ? cmp(av, bv) : -cmp(av, bv);
        });
      }
      // PostgREST returns at most max_rows (supabase/config.toml) per request, like the real API.
      out = out.slice(this.rangeFrom ?? 0).slice(0, Math.min(this.limitN ?? MAX_ROWS, MAX_ROWS));
      result = out.map((r) => withEmbeds(db, r, this.selectCols));
    } else if (this.mode === 'insert' || this.mode === 'upsert') {
      const keys = this.mode === 'upsert' ? this.conflict : PRIMARY_KEYS[table];
      result = [];
      for (const input of this.payload) {
        const row = { id: input.id ?? randomUUID(), created_at: new Date().toISOString(), ...input };
        const existing = keys ? rows.find((r) => keys.every((k) => r[k] === row[k])) : null;
        if (existing) {
          if (this.mode === 'insert') return { data: null, error: { code: '23505', message: `duplicate key value violates unique constraint on ${table}` } };
          if (this.ignoreDuplicates) continue;
          Object.assign(existing, input);
          result.push(existing);
        } else {
          rows.push(row);
          result.push(row);
        }
      }
      result = result.map((r) => withEmbeds(db, r, this.returning || '*'));
    } else if (this.mode === 'update') {
      result = this.matching().map((r) => Object.assign(r, this.payload));
      result = result.map((r) => withEmbeds(db, r, this.returning || '*'));
    } else {
      const doomed = new Set(this.matching());
      db.tables[table] = rows.filter((r) => !doomed.has(r));
      result = [...doomed];
    }
    db.log.push({ table, mode: this.mode, count: result.length });
    if (this.singleMode) {
      if (result.length > 1 && this.singleMode === 'single') return { data: null, error: { code: 'PGRST116', message: 'multiple rows' } };
      if (!result.length) return this.singleMode === 'single' ? { data: null, error: { code: 'PGRST116', message: 'no rows' } } : { data: null, error: null };
      return { data: result[0], error: null };
    }
    return { data: this.mode === 'select' || this.returning ? result : null, error: null };
  }

  then(resolve, reject) {
    try { resolve(this.run()); } catch (e) { reject(e); }
  }
}

const err = (code, message) => ({ data: null, error: { code, message } });

/** The SAST school year of a day (mirror of public.school_year_of). */
function schoolYearOf(db, day) {
  const years = rowsOf(db, 'academic_years').filter((y) => y.learners_start <= day).sort((a, b) => b.year - a.year);
  return years[0]?.year ?? Math.min(...rowsOf(db, 'academic_years').map((y) => y.year));
}

const sastDay = (d) => new Date(d.getTime() + 2 * 3600_000).toISOString().slice(0, 10);

/** JavaScript mirrors of the RPCs in migration 20261203130000 (checked against the SQL in tests/journey/db). */
const RPCS = {
  confirm_enrolment(db, studentId, { p_year, p_grade, p_passed, p_source, p_subjects }) {
    if (!studentId) return err('42501', 'No learner profile for this user');
    if (!(p_grade >= 10 && p_grade <= 12)) return err('22023', 'Grade must be 10, 11 or 12');
    if (!['setup', 'profile', 'rollover'].includes(p_source)) return err('22023', 'Unknown source');
    const today = sastDay(new Date());
    const current = schoolYearOf(db, today);
    if (p_year === current + 1) {
      if (!['setup', 'profile'].includes(p_source)) return err('22023', 'Next school year can only be chosen at setup or in the profile');
      const term4 = rowsOf(db, 'school_terms').find((t) => t.year === current && t.term === 4);
      const closed = rowsOf(db, 'academic_years').some((y) => y.year === current && y.learners_end < today);
      if (!rowsOf(db, 'academic_years').some((y) => y.year === p_year) || !((term4 && term4.start_date <= today) || closed)) return err('22023', 'Next school year can only be chosen from Term 4');
      const cur = rowsOf(db, 'enrolments').find((e) => e.student_id === studentId && e.academic_year === current && e.confirmed_at);
      if (cur && !(p_grade >= cur.grade && p_grade <= cur.grade + 1)) return err('22023', `Grade ${p_grade} does not follow from Grade ${cur.grade}`);
    } else if (p_year !== current) return err('22023', 'Only the current or next school year can be confirmed');
    const grade = rowsOf(db, 'grades').find((g) => g.grade_number === p_grade);
    if (!grade) return err('22023', 'Grade not found');
    const ids = [...new Set((p_subjects || []).map((s) => s.subject_id))];
    if (ids.length < 6) return err('22023', 'Choose at least 6 subjects');
    if (ids.some((id) => !rowsOf(db, 'subjects_catalog').some((c) => c.id === id && c.grade_id === grade.id))) return err('22023', `A subject is not offered in Grade ${p_grade}`);
    const now = new Date().toISOString();
    const enrolments = rowsOf(db, 'enrolments');
    const existing = enrolments.find((e) => e.student_id === studentId && e.academic_year === p_year);
    if (existing) Object.assign(existing, { grade: p_grade, grade_id: grade.id, passed: p_passed ?? existing.passed, confirmed_at: now, source: p_source, updated_at: now });
    else enrolments.push({ student_id: studentId, academic_year: p_year, grade: p_grade, grade_id: grade.id, passed: p_passed, confirmed_at: now, source: p_source, created_at: now, updated_at: now });
    db.tables.enrolment_subjects = rowsOf(db, 'enrolment_subjects').filter((r) => !(r.student_id === studentId && r.academic_year === p_year && !ids.includes(r.subject_id)));
    for (const id of ids) if (!db.tables.enrolment_subjects.some((r) => r.student_id === studentId && r.academic_year === p_year && r.subject_id === id)) db.tables.enrolment_subjects.push({ student_id: studentId, academic_year: p_year, subject_id: id });
    // Setup or the profile confirming the current year replaces a next-year answer given there earlier.
    if (p_year === current && ['setup', 'profile'].includes(p_source)) {
      db.tables.enrolments = rowsOf(db, 'enrolments').filter((e) => !(e.student_id === studentId && e.academic_year > p_year && ['setup', 'profile'].includes(e.source)));
    }
    // Only the latest school year drives the current grade.
    if (!rowsOf(db, 'enrolments').some((e) => e.student_id === studentId && e.academic_year > p_year)) {
      const student = rowsOf(db, 'students').find((s) => s.id === studentId);
      Object.assign(student, { grade_id: grade.id, grade: p_grade, updated_at: now });
      const clamp = (v, d) => Math.min(100, Math.max(0, Number.isFinite(Number(v)) && v !== null ? Number(v) : d));
      const subs = rowsOf(db, 'student_subjects');
      for (const s of p_subjects) {
        const current = clamp(s.current_percentage, 0);
        const values = { current_percentage: current, target_percentage: clamp(s.target_percentage, 60), priority: current < 50 ? 'critical' : current < 60 ? 'high' : 'medium' };
        const row = subs.find((r) => r.student_id === studentId && r.subject_id === s.subject_id);
        if (row) Object.assign(row, values);
        else subs.push({ id: randomUUID(), student_id: studentId, subject_id: s.subject_id, ...values });
      }
      db.tables.student_subjects = subs.filter((r) => r.student_id !== studentId || ids.includes(r.subject_id));
    }
    return { data: null, error: null };
  },

  answer_rollover(db, studentId, { p_year, p_grade, p_passed }) {
    if (!studentId) return err('42501', 'No learner profile for this user');
    if (p_passed === null || p_passed === undefined) return err('22023', 'Say whether you passed');
    if (p_year !== schoolYearOf(db, sastDay(new Date()))) return err('22023', 'Only the current school year can be confirmed');
    const enrolments = rowsOf(db, 'enrolments');
    if (enrolments.some((e) => e.student_id === studentId && e.academic_year === p_year && e.confirmed_at)) return err('22023', 'This school year is already confirmed');
    const earlier = enrolments.filter((e) => e.student_id === studentId && e.academic_year < p_year && e.confirmed_at).sort((a, b) => b.academic_year - a.academic_year)[0];
    let from = earlier?.grade;
    if (from == null) {
      const s = rowsOf(db, 'students').find((x) => x.id === studentId);
      from = rowsOf(db, 'grades').find((g) => g.id === s?.grade_id)?.grade_number ?? s?.grade;
    }
    if (from !== 10 && from !== 11) return err('22023', 'Only Grades 10 and 11 move up here');
    if (p_grade !== (p_passed ? from + 1 : from)) return err('22023', `Grade ${p_grade} does not follow from Grade ${from}`);
    const grade = rowsOf(db, 'grades').find((g) => g.grade_number === p_grade);
    const now = new Date().toISOString();
    const existing = enrolments.find((e) => e.student_id === studentId && e.academic_year === p_year);
    if (existing) Object.assign(existing, { grade: p_grade, grade_id: grade.id, passed: p_passed, source: 'rollover', updated_at: now });
    else enrolments.push({ student_id: studentId, academic_year: p_year, grade: p_grade, grade_id: grade.id, passed: p_passed, confirmed_at: null, source: 'rollover', created_at: now, updated_at: now });
    return { data: null, error: null };
  },

  answer_missed_year(db, studentId, { p_year, p_grade, p_passed }) {
    if (!studentId) return err('42501', 'No learner profile for this user');
    if (p_passed === null || p_passed === undefined) return err('22023', 'Say whether you passed');
    const current = schoolYearOf(db, sastDay(new Date()));
    const enrolments = rowsOf(db, 'enrolments');
    const latest = enrolments.filter((e) => e.student_id === studentId && e.confirmed_at).sort((a, b) => b.academic_year - a.academic_year)[0];
    let latestYear = latest?.academic_year;
    let from = latest?.grade;
    if (latestYear == null) {
      const s = rowsOf(db, 'students').find((x) => x.id === studentId);
      latestYear = schoolYearOf(db, sastDay(new Date(s.created_at)));
      from = rowsOf(db, 'grades').find((g) => g.id === s?.grade_id)?.grade_number ?? s?.grade;
    }
    if (p_year !== latestYear + 1 || p_year >= current) return err('22023', 'Only a school year Fundza missed can be filled in');
    if (from !== 10 && from !== 11) return err('22023', 'Only Grades 10 and 11 move up here');
    if (p_grade !== (p_passed ? from + 1 : from)) return err('22023', `Grade ${p_grade} does not follow from Grade ${from}`);
    const grade = rowsOf(db, 'grades').find((g) => g.grade_number === p_grade);
    const now = new Date().toISOString();
    const existing = enrolments.find((e) => e.student_id === studentId && e.academic_year === p_year);
    if (existing) Object.assign(existing, { grade: p_grade, grade_id: grade.id, passed: p_passed, confirmed_at: now, source: 'rollover', updated_at: now });
    else enrolments.push({ student_id: studentId, academic_year: p_year, grade: p_grade, grade_id: grade.id, passed: p_passed, confirmed_at: now, source: 'rollover', created_at: now, updated_at: now });
    return { data: null, error: null };
  },

  withdraw_rollover_answer(db, studentId, { p_year }) {
    if (!studentId) return err('42501', 'No learner profile for this user');
    if (p_year !== schoolYearOf(db, sastDay(new Date()))) return err('22023', 'Only the current school year can be changed');
    const enrolments = rowsOf(db, 'enrolments');
    if (enrolments.some((e) => e.student_id === studentId && e.academic_year === p_year && e.confirmed_at)) return err('22023', 'This school year is already confirmed');
    db.tables.enrolments = enrolments.filter((e) => !(e.student_id === studentId && e.academic_year === p_year && !e.confirmed_at && e.source === 'rollover'));
    return { data: null, error: null };
  },
};

/** A client bound to a database. `admin` skips nothing extra (there is no RLS here); it only names the caller. */
export function clientFor(db, { admin = false } = {}) {
  const currentStudentId = () => rowsOf(db, 'students').find((s) => s.auth_user_id === db.authUser?.id)?.id ?? null;
  return {
    admin,
    from: (table) => new Query(db, table),
    rpc: async (name, args) => {
      if (db.missingSchema) return err('PGRST202', `Could not find the function public.${name}`);
      const fn = RPCS[name];
      if (!fn) return err('PGRST202', `Could not find the function public.${name}`);
      return fn(db, currentStudentId(), args);
    },
    auth: {
      getUser: async () => ({ data: { user: db.authUser }, error: null }),
      getSession: async () => ({ data: { session: db.authUser ? { user: db.authUser } : null }, error: null }),
    },
    storage: {
      from: () => ({
        download: async (file) => (db.files?.[file] ? { data: new Blob([db.files[file]]), error: null } : { data: null, error: { message: 'not found' } }),
        remove: async () => ({ data: null, error: null }),
        createSignedUrl: async () => ({ data: null, error: null }),
      }),
    },
  };
}

/** The database the swapped `@/lib/supabase*` modules use; the simulator points it at a persona. */
export const active = { db: createDb() };
export function activateDb(db) { active.db = db; return db; }
