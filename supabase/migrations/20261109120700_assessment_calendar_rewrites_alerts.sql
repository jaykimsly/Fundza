-- Assessment calendar, per-district exam dates, rewrites and learner alerts.
--
-- * school_terms / assessment_windows move the school calendar out of code (architecture §3.3).
--   Windows have a scope: national (NSC finals, supplementary), provincial (trial exams)
--   or district (school-set tests), so dates can differ per province and district.
-- * exam_timetable gains the same scope so per-paper dates can be stored per province/district.
-- * learner_rewrites records subjects a learner will rewrite (e.g. May/June supplementary).
-- * learner_alerts holds in-app alerts (exam soon, rewrite exam, registration reminder),
--   generated server-side by /api/alerts.

create table if not exists public.school_terms (
  year integer not null,
  term integer not null check (term between 1 and 4),
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  source text not null,
  verified boolean not null default false,
  primary key (year, term)
);

create table if not exists public.assessment_windows (
  id text primary key,
  name text not null,
  short_name text not null,
  kind text not null check (kind in ('term_tests', 'june', 'prelims', 'nsc_final', 'supplementary', 'year_end')),
  grades integer[] not null,
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  scope text not null default 'national' check (scope in ('national', 'provincial', 'district')),
  province text,
  district text,
  source text not null,
  source_url text,
  verified boolean not null default false,
  updated_at timestamptz not null default now(),
  check ((scope = 'national' and province is null and district is null)
      or (scope = 'provincial' and province is not null and district is null)
      or (scope = 'district' and province is not null and district is not null))
);
create index if not exists assessment_windows_dates_idx on public.assessment_windows (start_date, end_date);

alter table public.exam_timetable
  add column if not exists window_id text references public.assessment_windows(id) on delete set null,
  add column if not exists scope text not null default 'national',
  add column if not exists province text,
  add column if not exists district text;
alter table public.exam_timetable drop constraint if exists exam_timetable_scope_check;
alter table public.exam_timetable add constraint exam_timetable_scope_check check (scope in ('national', 'provincial', 'district'));
-- The same paper can run on different dates in different provinces/districts (trial exams).
alter table public.exam_timetable drop constraint if exists exam_timetable_unique_paper;
create unique index if not exists exam_timetable_unique_paper_scoped on public.exam_timetable
  (grade_number, exam_type, exam_date, start_time, subject_name, paper, coalesce(province, ''), coalesce(district, ''));

create table if not exists public.learner_rewrites (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  subject_id uuid not null references public.subjects_catalog(id) on delete cascade,
  window_id text not null references public.assessment_windows(id) on delete cascade,
  reason text not null default 'failed' check (reason in ('failed', 'improve_mark', 'missed')),
  status text not null default 'planned' check (status in ('planned', 'registered', 'written')),
  created_at timestamptz not null default now(),
  unique (student_id, subject_id, window_id)
);

create table if not exists public.learner_alerts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  kind text not null check (kind in ('exam_soon', 'rewrite_exam', 'rewrite_registration', 'window_start')),
  title text not null,
  body text not null,
  link text,
  due_at timestamptz,
  dedupe_key text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (student_id, dedupe_key)
);
create index if not exists learner_alerts_student_idx on public.learner_alerts (student_id, read_at, due_at);

-- RLS: calendar data is public; rewrites and alerts belong to the learner.
alter table public.school_terms enable row level security;
alter table public.assessment_windows enable row level security;
alter table public.learner_rewrites enable row level security;
alter table public.learner_alerts enable row level security;

drop policy if exists "Anyone can read school terms" on public.school_terms;
create policy "Anyone can read school terms" on public.school_terms for select using (true);
drop policy if exists "Anyone can read assessment windows" on public.assessment_windows;
create policy "Anyone can read assessment windows" on public.assessment_windows for select using (true);

drop policy if exists "Learners manage their rewrites" on public.learner_rewrites;
create policy "Learners manage their rewrites" on public.learner_rewrites for all to authenticated
  using (student_id = public.current_student_id()) with check (student_id = public.current_student_id());

drop policy if exists "Learners read their alerts" on public.learner_alerts;
create policy "Learners read their alerts" on public.learner_alerts for select to authenticated
  using (student_id = public.current_student_id());
drop policy if exists "Learners mark their alerts read" on public.learner_alerts;
create policy "Learners mark their alerts read" on public.learner_alerts for update to authenticated
  using (student_id = public.current_student_id()) with check (student_id = public.current_student_id());
-- Alerts are created by the server (service role) only.

-- Seed: terms and national windows (sources noted; unverified dates are flagged).
insert into public.school_terms (year, term, start_date, end_date, source, verified) values
  (2026, 4, '2026-10-06', '2026-12-09', 'Approximate 2026 public school calendar (confirm against 2026 gazette)', false),
  (2027, 1, '2027-01-13', '2027-03-19', 'DBE Published 2027 School Calendar, Government Gazette 52178', true),
  (2027, 2, '2027-04-06', '2027-06-25', 'DBE Published 2027 School Calendar, Government Gazette 52178', true),
  (2027, 3, '2027-07-20', '2027-09-22', 'DBE Published 2027 School Calendar, Government Gazette 52178', true),
  (2027, 4, '2027-10-05', '2027-12-08', 'DBE Published 2027 School Calendar, Government Gazette 52178', true)
on conflict (year, term) do update set start_date = excluded.start_date, end_date = excluded.end_date, source = excluded.source, verified = excluded.verified;

insert into public.assessment_windows (id, name, short_name, kind, grades, start_date, end_date, scope, source, source_url, verified) values
  ('nsc-2026', 'NSC final examinations 2026', 'NSC finals', 'nsc_final', '{12}', '2026-10-13', '2026-11-26', 'national', 'DBE 2026 NSC timetable', 'https://www.education.gov.za/Examinations.aspx', true),
  ('year-end-2026', 'End-of-year school exams 2026', 'Year-end exams', 'year_end', '{10,11}', '2026-11-02', '2026-11-27', 'national', 'Typical Term 4 programme of assessment; schools set exact dates', null, false),
  ('t1-tests-2027', 'Term 1 tests 2027', 'Term 1 tests', 'term_tests', '{10,11,12}', '2027-02-15', '2027-03-19', 'national', 'Term 1 programme of assessment; schools set exact dates', null, false),
  ('supp-2027', 'NSC May/June supplementary examinations 2027', 'Rewrites (May/June)', 'supplementary', '{12}', '2027-05-10', '2027-06-25', 'national', 'Expected window; DBE publishes the May/June timetable early in the year', 'https://www.education.gov.za/Examinations.aspx', false),
  ('june-2027', 'June examinations 2027', 'June exams', 'june', '{10,11,12}', '2027-05-24', '2027-06-25', 'national', 'Term 2 programme of assessment; provinces/schools set exact dates', null, false),
  ('prelims-2027', 'Preparatory (trial) examinations 2027', 'Trials', 'prelims', '{12}', '2027-08-23', '2027-09-17', 'national', 'Provincial preparatory timetables are published mid-year; replace with provincial rows', null, false),
  ('nsc-2027', 'NSC final examinations 2027', 'NSC finals', 'nsc_final', '{12}', '2027-10-12', '2027-11-26', 'national', 'Expected window; DBE publishes the timetable during 2027', 'https://www.education.gov.za/Examinations.aspx', false)
on conflict (id) do update set name = excluded.name, short_name = excluded.short_name, kind = excluded.kind, grades = excluded.grades,
  start_date = excluded.start_date, end_date = excluded.end_date, scope = excluded.scope, source = excluded.source,
  source_url = excluded.source_url, verified = excluded.verified, updated_at = now();
