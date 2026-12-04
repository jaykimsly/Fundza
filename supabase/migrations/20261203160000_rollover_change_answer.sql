-- "Change answer" in the rollover dialog (bug B16, decisions 0039 and 0045).
--
-- answer_rollover() saves "Did you pass?" as an unconfirmed enrolment so the subject picker resumes
-- after a reload. "Change answer" only went back in the browser, so a reload resumed the old answer.
-- Learners cannot write enrolments directly (0045), so this checked function removes the answer:
-- only the signed-in learner's own row, only for the current school year, only while it is
-- unconfirmed and came from the rollover. A confirmed year is refused.

create or replace function public.withdraw_rollover_answer(p_year integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student uuid := public.current_student_id();
begin
  if v_student is null then raise exception 'No learner profile for this user' using errcode = '42501'; end if;
  if p_year is distinct from public.school_year_of((now() at time zone 'Africa/Johannesburg')::date) then
    raise exception 'Only the current school year can be changed' using errcode = '22023';
  end if;
  if exists (select 1 from public.enrolments where student_id = v_student and academic_year = p_year and confirmed_at is not null) then
    raise exception 'This school year is already confirmed' using errcode = '22023';
  end if;
  delete from public.enrolments
  where student_id = v_student and academic_year = p_year and confirmed_at is null and source = 'rollover';
end;
$$;

revoke all on function public.withdraw_rollover_answer(integer) from public, anon;
grant execute on function public.withdraw_rollover_answer(integer) to authenticated;
