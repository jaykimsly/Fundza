-- A school year the learner skipped still gets its enrolment (bug B15, decisions 0039 and 0045).
--
-- 0039 keeps one enrolment per learner per school year, but a learner who did not sign in for a whole
-- year was asked once, from their last known grade, and the missed year got no row. The rollover
-- dialog now asks about each missed year first, oldest first ("In 2026, did you pass to Grade 11?"),
-- and this checked function saves the answer. A past year has no subject step: Fundza does not know
-- that year's subjects, so the row is confirmed with none. Then answer_rollover() and
-- confirm_enrolment() handle the current year as before.
--
-- Checks: the signed-in learner's own row; the year is the one after their latest confirmed year (or
-- the year they joined, with no rows) and before the current school year; nothing is confirmed for it
-- or later; their grade then was 10 or 11; the grade follows (passed: one up, repeating: the same).

create or replace function public.answer_missed_year(p_year integer, p_grade integer, p_passed boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student uuid := public.current_student_id();
  v_current integer := public.school_year_of((now() at time zone 'Africa/Johannesburg')::date);
  v_latest integer;
  v_from integer;
  v_grade_id uuid;
begin
  if v_student is null then raise exception 'No learner profile for this user' using errcode = '42501'; end if;
  if p_passed is null then raise exception 'Say whether you passed' using errcode = '22023'; end if;
  select academic_year, grade into v_latest, v_from from public.enrolments
    where student_id = v_student and confirmed_at is not null
    order by academic_year desc limit 1;
  if v_latest is null then
    select public.school_year_of((s.created_at at time zone 'Africa/Johannesburg')::date), coalesce(g.grade_number, s.grade)
      into v_latest, v_from
      from public.students s left join public.grades g on g.id = s.grade_id where s.id = v_student;
  end if;
  if p_year is distinct from v_latest + 1 or p_year >= v_current then
    raise exception 'Only a school year Fundza missed can be filled in' using errcode = '22023';
  end if;
  if v_from not in (10, 11) then raise exception 'Only Grades 10 and 11 move up here' using errcode = '22023'; end if;
  if p_grade is distinct from (case when p_passed then v_from + 1 else v_from end) then
    raise exception 'Grade % does not follow from Grade %', p_grade, v_from using errcode = '22023';
  end if;
  select id into v_grade_id from public.grades where grade_number = p_grade;
  if v_grade_id is null then raise exception 'Grade not found' using errcode = '22023'; end if;

  insert into public.enrolments (student_id, academic_year, grade, grade_id, passed, confirmed_at, source, updated_at)
  values (v_student, p_year, p_grade, v_grade_id, p_passed, now(), 'rollover', now())
  on conflict (student_id, academic_year) do update
    set grade = excluded.grade, grade_id = excluded.grade_id, passed = excluded.passed,
        confirmed_at = now(), source = excluded.source, updated_at = now();
end;
$$;

revoke all on function public.answer_missed_year(integer, integer, boolean) from public, anon;
grant execute on function public.answer_missed_year(integer, integer, boolean) to authenticated;
