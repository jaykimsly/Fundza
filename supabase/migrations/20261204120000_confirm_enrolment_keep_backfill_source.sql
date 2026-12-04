-- confirm_enrolment(): a profile save keeps a backfilled enrolment marked 'backfill'.
--
-- 20261203150000 set source = 'profile' whenever the profile re-confirmed this year's row. matricStage
-- trusts any row that is not 'backfill' (PR #36), so a Grade 12 whose row was backfilled from a
-- sign-up after the last NSC paper would, after any profile edit, suddenly get the results stages.
-- The profile only re-confirms an existing row there; it does not ask which year the grade is for.
-- Same body, signature and grants as 20261203150000 apart from the source rule on conflict.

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
        confirmed_at = now(),
        -- A profile save re-confirms the row but is not an answer about the year, so a backfilled
        -- row stays 'backfill' (matricStage only trusts rows a learner chose the year for).
        source = case when excluded.source = 'profile' and enrolments.source = 'backfill' then enrolments.source else excluded.source end,
        updated_at = now();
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
