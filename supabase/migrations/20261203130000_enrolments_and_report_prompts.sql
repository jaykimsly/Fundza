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

-- RLS: a learner reads only their own enrolments; they are written only through confirm_enrolment()
-- and answer_rollover(), which check the year, grade and subjects. Snoozes are the learner's own.
alter table public.enrolments enable row level security;
alter table public.enrolment_subjects enable row level security;
alter table public.report_prompt_snoozes enable row level security;

drop policy if exists "Learners manage their enrolments" on public.enrolments;
drop policy if exists "Learners read their enrolments" on public.enrolments;
create policy "Learners read their enrolments" on public.enrolments for select to authenticated
  using (student_id = public.current_student_id());
drop policy if exists "Learners manage their enrolment subjects" on public.enrolment_subjects;
drop policy if exists "Learners read their enrolment subjects" on public.enrolment_subjects;
create policy "Learners read their enrolment subjects" on public.enrolment_subjects for select to authenticated
  using (student_id = public.current_student_id());
drop policy if exists "Learners manage their report snoozes" on public.report_prompt_snoozes;
create policy "Learners manage their report snoozes" on public.report_prompt_snoozes for all to authenticated
  using (student_id = public.current_student_id()) with check (student_id = public.current_student_id());

-- The school year a day belongs to: the latest year that has started for learners (the year-end
-- holidays belong to the year just ended), or the first seeded year for days before it. Same rule as
-- schoolYear() in lib/school-calendar.ts.
create or replace function public.school_year_of(p_day date)
returns integer
language sql
stable
set search_path = public
as $$
  select coalesce(
    (select year from public.academic_years where learners_start <= p_day order by year desc limit 1),
    (select min(year) from public.academic_years)
  );
$$;

/**
 * Confirm the signed-in learner's grade and subjects for a school year in one transaction:
 * writes the enrolment and its subjects, and also students.grade_id/grade and student_subjects
 * (carrying over the marks the client passes). At least 6 subjects. p_subjects is
 * [{ subject_id, current_percentage, target_percentage }]; every subject must be in the grade's catalogue.
 * The year is the current school year, or (setup and profile only, from the start of the current
 * year's Term 4) the next one, for a learner who gives the grade they start next year. That grade must
 * follow from a confirmed current year (the same grade or one up). Confirming the current year from
 * setup or the profile drops such a next-year row, so the learner can change their answer.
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
  v_today date := (now() at time zone 'Africa/Johannesburg')::date;
  v_current integer := public.school_year_of(v_today);
  v_current_grade integer;
begin
  if v_student is null then raise exception 'No learner profile for this user' using errcode = '42501'; end if;
  if p_grade not between 10 and 12 then raise exception 'Grade must be 10, 11 or 12' using errcode = '22023'; end if;
  if p_source not in ('setup', 'profile', 'rollover') then raise exception 'Unknown source' using errcode = '22023'; end if;
  if p_year = v_current + 1 then
    -- Next year: only from setup or the profile, once the current year's Term 4 has started
    -- (or school has closed), and only for a seeded year. Same window as gradeYearChoice().
    if p_source not in ('setup', 'profile') then
      raise exception 'Next school year can only be chosen at setup or in the profile' using errcode = '22023';
    end if;
    if not exists (select 1 from public.academic_years where year = p_year)
       or not (exists (select 1 from public.school_terms where year = v_current and term = 4 and start_date <= v_today)
               or exists (select 1 from public.academic_years where year = v_current and learners_end < v_today)) then
      raise exception 'Next school year can only be chosen from Term 4' using errcode = '22023';
    end if;
    select grade into v_current_grade from public.enrolments
    where student_id = v_student and academic_year = v_current and confirmed_at is not null;
    if v_current_grade is not null and p_grade not between v_current_grade and v_current_grade + 1 then
      raise exception 'Grade % does not follow from Grade %', p_grade, v_current_grade using errcode = '22023';
    end if;
  elsif p_year is distinct from v_current then
    raise exception 'Only the current or next school year can be confirmed' using errcode = '22023';
  end if;
  select id into v_grade_id from public.grades where grade_number = p_grade;
  if v_grade_id is null then raise exception 'Grade not found' using errcode = '22023'; end if;

  select coalesce(array_agg(distinct (s->>'subject_id')::uuid), '{}') into v_ids from jsonb_array_elements(coalesce(p_subjects, '[]'::jsonb)) s;
  -- Same minimum as MIN_SUBJECTS in lib/school-progress.ts (setup, profile and rollover pickers).
  if coalesce(array_length(v_ids, 1), 0) < 6 then raise exception 'Choose at least 6 subjects' using errcode = '22023'; end if;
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

  -- Setup or the profile confirming the current year replaces a next-year answer given there earlier.
  if p_year = v_current and p_source in ('setup', 'profile') then
    delete from public.enrolments where student_id = v_student and academic_year > p_year and source in ('setup', 'profile');
  end if;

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

/**
 * First step of the rollover: "Did you pass to Grade N+1?". Saves this school year's enrolment
 * unconfirmed (confirmed_at null) so the subject picker resumes if the learner leaves; the grade must
 * follow from their latest confirmed year (passed: one up, repeating: the same). confirm_enrolment()
 * then saves the subjects and confirms it. A year that is already confirmed is refused.
 */
create or replace function public.answer_rollover(p_year integer, p_grade integer, p_passed boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student uuid := public.current_student_id();
  v_from integer;
  v_grade_id uuid;
begin
  if v_student is null then raise exception 'No learner profile for this user' using errcode = '42501'; end if;
  if p_passed is null then raise exception 'Say whether you passed' using errcode = '22023'; end if;
  if p_year is distinct from public.school_year_of((now() at time zone 'Africa/Johannesburg')::date) then
    raise exception 'Only the current school year can be confirmed' using errcode = '22023';
  end if;
  if exists (select 1 from public.enrolments where student_id = v_student and academic_year = p_year and confirmed_at is not null) then
    raise exception 'This school year is already confirmed' using errcode = '22023';
  end if;
  select grade into v_from from public.enrolments
    where student_id = v_student and academic_year < p_year and confirmed_at is not null
    order by academic_year desc limit 1;
  if v_from is null then select coalesce(g.grade_number, s.grade) into v_from from public.students s left join public.grades g on g.id = s.grade_id where s.id = v_student; end if;
  if v_from not in (10, 11) then raise exception 'Only Grades 10 and 11 move up here' using errcode = '22023'; end if;
  if p_grade is distinct from (case when p_passed then v_from + 1 else v_from end) then
    raise exception 'Grade % does not follow from Grade %', p_grade, v_from using errcode = '22023';
  end if;
  select id into v_grade_id from public.grades where grade_number = p_grade;
  if v_grade_id is null then raise exception 'Grade not found' using errcode = '22023'; end if;

  insert into public.enrolments (student_id, academic_year, grade, grade_id, passed, confirmed_at, source, updated_at)
  values (v_student, p_year, p_grade, v_grade_id, p_passed, null, 'rollover', now())
  on conflict (student_id, academic_year) do update
    set grade = excluded.grade, grade_id = excluded.grade_id, passed = excluded.passed, source = excluded.source, updated_at = now();
end;
$$;

revoke all on function public.answer_rollover(integer, integer, boolean) from public, anon;
grant execute on function public.answer_rollover(integer, integer, boolean) to authenticated;

-- Backfill: each learner gets an enrolment for the school year they joined in, from their current
-- grade and subjects, so the next year's rollover can ask them (decision 0039, Consequences). The year
-- comes from academic_years, never a fixed date, so this is right whenever the migration is applied.
insert into public.enrolments (student_id, academic_year, grade, grade_id, passed, confirmed_at, source)
select s.id, public.school_year_of((s.created_at at time zone 'Africa/Johannesburg')::date),
       coalesce(g.grade_number, s.grade), coalesce(s.grade_id, gn.id), null, now(), 'backfill'
from public.students s
left join public.grades g on g.id = s.grade_id
left join public.grades gn on gn.grade_number = s.grade
where coalesce(g.grade_number, s.grade) between 10 and 12
  and public.school_year_of((s.created_at at time zone 'Africa/Johannesburg')::date) is not null
on conflict (student_id, academic_year) do nothing;

insert into public.enrolment_subjects (student_id, academic_year, subject_id)
select ss.student_id, e.academic_year, ss.subject_id
from public.student_subjects ss
join public.enrolments e on e.student_id = ss.student_id and e.source = 'backfill'
where ss.subject_id is not null
on conflict do nothing;

-- Reports uploaded before this migration: the school year they were uploaded in, except that a
-- Term 4 (or final) report uploaded before the end of the next year's Term 1 belongs to the year
-- before (same rule as reportAcademicYear() in lib/school-progress.ts). Uploads from before the first
-- seeded year use the calendar year, minus one for a Term 4 report sent in January to March.
update public.analysis_jobs j
set academic_year = case
  when not (coalesce(trim(j.term), '') ~* '^term\s*4$' or coalesce(j.term, '') ~* 'final') then
    coalesce(y.year, extract(year from d.day)::int)
  when y.year is null then
    extract(year from d.day)::int - case when extract(month from d.day) <= 3 then 1 else 0 end
  when t1.end_date is not null and d.day <= t1.end_date then y.year - 1
  else y.year
end
from (select id, (created_at at time zone 'Africa/Johannesburg')::date as day from public.analysis_jobs where academic_year is null) d
left join public.academic_years y on y.year = (select year from public.academic_years where learners_start <= d.day order by year desc limit 1)
left join public.school_terms t1 on t1.year = y.year and t1.term = 1
where j.id = d.id and j.academic_year is null;
