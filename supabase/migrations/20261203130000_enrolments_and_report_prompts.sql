-- Enrolments, grade rollover and the Term 3 / Term 4 report prompt (decision 0039).
--
-- * enrolments: one row per learner per school year (grade, whether they passed into it, when they
--   confirmed it). students.grade_id / students.grade stay the current grade so existing screens
--   keep working; confirm_enrolment() keeps the two in step.
--   confirmed_at is null while a rollover is half done (the learner answered "Did you pass?" but has
--   not saved subjects yet), so the rollover can resume and is never shown again once confirmed.
-- * enrolment_subjects: the subjects taken that year; last year's rows stay as history.
-- * report_prompt_snoozes: "I don't have it yet" on the report banner, per school year and term.
-- * analysis_jobs.academic_year / report_grade: which school year and grade a report belongs to, so
--   a Term 4 report uploaded in January is filed under the year that just ended.
-- * learner_alerts.kind gains report_needed.

create table if not exists public.enrolments (
  student_id uuid not null references public.students(id) on delete cascade,
  academic_year integer not null,
  grade integer not null check (grade between 10 and 12),
  grade_id uuid references public.grades(id),
  -- true: moved up into this grade; false: repeating it; null: first year in Fundza or backfilled.
  passed boolean,
  confirmed_at timestamptz,
  source text not null check (source in ('backfill', 'setup', 'profile', 'rollover')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (student_id, academic_year)
);

create table if not exists public.enrolment_subjects (
  student_id uuid not null,
  academic_year integer not null,
  subject_id uuid not null references public.subjects_catalog(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (student_id, academic_year, subject_id),
  foreign key (student_id, academic_year) references public.enrolments(student_id, academic_year) on delete cascade
);

create table if not exists public.report_prompt_snoozes (
  student_id uuid not null references public.students(id) on delete cascade,
  academic_year integer not null,
  term integer not null check (term in (3, 4)),
  snoozed_until timestamptz not null,
  reason text check (reason is null or char_length(reason) <= 200),
  updated_at timestamptz not null default now(),
  primary key (student_id, academic_year, term)
);

alter table public.analysis_jobs add column if not exists academic_year integer;
alter table public.analysis_jobs add column if not exists report_grade integer check (report_grade is null or report_grade between 10 and 12);
create index if not exists analysis_jobs_student_year_idx on public.analysis_jobs (student_id, academic_year, term);

alter table public.learner_alerts drop constraint if exists learner_alerts_kind_check;
alter table public.learner_alerts add constraint learner_alerts_kind_check
  check (kind in ('exam_soon', 'rewrite_exam', 'rewrite_registration', 'window_start', 'report_needed'));

-- RLS: a learner reads and writes only their own rows.
alter table public.enrolments enable row level security;
alter table public.enrolment_subjects enable row level security;
alter table public.report_prompt_snoozes enable row level security;

drop policy if exists "Learners manage their enrolments" on public.enrolments;
create policy "Learners manage their enrolments" on public.enrolments for all to authenticated
  using (student_id = public.current_student_id()) with check (student_id = public.current_student_id());
drop policy if exists "Learners manage their enrolment subjects" on public.enrolment_subjects;
create policy "Learners manage their enrolment subjects" on public.enrolment_subjects for all to authenticated
  using (student_id = public.current_student_id()) with check (student_id = public.current_student_id());
drop policy if exists "Learners manage their report snoozes" on public.report_prompt_snoozes;
create policy "Learners manage their report snoozes" on public.report_prompt_snoozes for all to authenticated
  using (student_id = public.current_student_id()) with check (student_id = public.current_student_id());

/**
 * Confirm the signed-in learner's grade and subjects for a school year in one transaction: writes the
 * enrolment and its subjects, and for the current year also students.grade_id/grade and
 * student_subjects (carrying over the marks the client passes). p_subjects is
 * [{ subject_id, current_percentage, target_percentage }]; every subject must be in the grade's catalogue.
 */
create or replace function public.confirm_enrolment(p_year integer, p_grade integer, p_passed boolean, p_source text, p_subjects jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student uuid := public.current_student_id();
  v_grade_id uuid;
  v_ids uuid[];
begin
  if v_student is null then raise exception 'No learner profile for this user' using errcode = '42501'; end if;
  if p_grade not between 10 and 12 then raise exception 'Grade must be 10, 11 or 12' using errcode = '22023'; end if;
  if p_source not in ('setup', 'profile', 'rollover') then raise exception 'Unknown source' using errcode = '22023'; end if;
  if not exists (select 1 from public.academic_years where year = p_year) then raise exception 'Unknown school year' using errcode = '22023'; end if;
  select id into v_grade_id from public.grades where grade_number = p_grade;
  if v_grade_id is null then raise exception 'Grade not found' using errcode = '22023'; end if;

  select coalesce(array_agg(distinct (s->>'subject_id')::uuid), '{}') into v_ids from jsonb_array_elements(coalesce(p_subjects, '[]'::jsonb)) s;
  if coalesce(array_length(v_ids, 1), 0) = 0 then raise exception 'Choose at least one subject' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v_ids) u(sid) where not exists (select 1 from public.subjects_catalog c where c.id = u.sid and c.grade_id = v_grade_id)) then
    raise exception 'A subject is not offered in Grade %', p_grade using errcode = '22023';
  end if;

  insert into public.enrolments (student_id, academic_year, grade, grade_id, passed, confirmed_at, source, updated_at)
  values (v_student, p_year, p_grade, v_grade_id, p_passed, now(), p_source, now())
  on conflict (student_id, academic_year) do update
    set grade = excluded.grade, grade_id = excluded.grade_id, passed = coalesce(excluded.passed, enrolments.passed),
        confirmed_at = now(), source = excluded.source, updated_at = now();
  delete from public.enrolment_subjects where student_id = v_student and academic_year = p_year and subject_id <> all (v_ids);
  insert into public.enrolment_subjects (student_id, academic_year, subject_id)
  select v_student, p_year, u.sid from unnest(v_ids) u(sid)
  on conflict do nothing;

  -- Only the latest school year drives the current grade.
  if not exists (select 1 from public.enrolments where student_id = v_student and academic_year > p_year) then
    update public.students set grade_id = v_grade_id, grade = p_grade, updated_at = now() where id = v_student;
    insert into public.student_subjects (student_id, subject_id, current_percentage, target_percentage, priority)
    select v_student, (s->>'subject_id')::uuid,
           least(100, greatest(0, coalesce((s->>'current_percentage')::int, 0))),
           least(100, greatest(0, coalesce((s->>'target_percentage')::int, 60))),
           case when coalesce((s->>'current_percentage')::int, 0) < 50 then 'critical' when coalesce((s->>'current_percentage')::int, 0) < 60 then 'high' else 'medium' end
    from jsonb_array_elements(coalesce(p_subjects, '[]'::jsonb)) s
    on conflict (student_id, subject_id) do update
      set current_percentage = excluded.current_percentage, target_percentage = excluded.target_percentage, priority = excluded.priority;
    delete from public.student_subjects where student_id = v_student and subject_id <> all (v_ids);
  end if;
end;
$$;

revoke all on function public.confirm_enrolment(integer, integer, boolean, text, jsonb) from public, anon;
grant execute on function public.confirm_enrolment(integer, integer, boolean, text, jsonb) to authenticated;

-- Backfill: learners who joined before the 2027 school year get a 2026 enrolment from their current
-- grade and subjects, so the January 2027 rollover can ask them (decision 0039, Consequences).
insert into public.enrolments (student_id, academic_year, grade, grade_id, passed, confirmed_at, source)
select s.id, 2026, coalesce(g.grade_number, s.grade), coalesce(s.grade_id, gn.id), null, now(), 'backfill'
from public.students s
left join public.grades g on g.id = s.grade_id
left join public.grades gn on gn.grade_number = s.grade
where coalesce(g.grade_number, s.grade) between 10 and 12
  and s.created_at < '2027-01-13'
on conflict (student_id, academic_year) do nothing;

insert into public.enrolment_subjects (student_id, academic_year, subject_id)
select ss.student_id, 2026, ss.subject_id
from public.student_subjects ss
join public.enrolments e on e.student_id = ss.student_id and e.academic_year = 2026 and e.source = 'backfill'
where ss.subject_id is not null
on conflict do nothing;

-- Reports uploaded before this migration belong to the calendar year they were uploaded in.
update public.analysis_jobs
set academic_year = extract(year from created_at at time zone 'Africa/Johannesburg')::int
where academic_year is null;
