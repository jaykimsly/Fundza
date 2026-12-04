-- Enrolment backfill by the school year a learner was last active in (bug B18, decision 0039).
--
-- 20261203130000 backfilled each learner's current grade under the school year they JOINED in. A
-- learner who joined in 2025 and is still using Fundza in 2026 got a 2025 row, though 0039 says
-- "Learners active in 2026 get a 2026 enrolment row from their current grade". Their current grade
-- is the grade of the year they were last active in, so the backfill year is now the school year of
-- their latest sign-up, quiz or report upload (never later than today's school year).
--
-- Only rows this backfill owns change: a learner with no enrolment gets one, and a 'backfill' row for
-- an earlier year is moved (with its subjects) to the active year when that year has no row yet.
-- Rows written by setup, the profile or the rollover are never touched. Safe to run again.

create temporary table enrolment_backfill_years as
select s.id as student_id,
       coalesce(g.grade_number, s.grade) as grade,
       coalesce(s.grade_id, gn.id) as grade_id,
       least(
         public.school_year_of((now() at time zone 'Africa/Johannesburg')::date),
         public.school_year_of((greatest(
           s.created_at,
           (select max(q.completed_at) from public.quiz_attempts q where q.student_id = s.id),
           (select max(j.created_at) from public.analysis_jobs j where j.student_id = s.id)
         ) at time zone 'Africa/Johannesburg')::date)
       ) as academic_year
from public.students s
left join public.grades g on g.id = s.grade_id
left join public.grades gn on gn.grade_number = s.grade
where coalesce(g.grade_number, s.grade) between 10 and 12;

-- The active year's row, for learners who have none for it and no enrolment written by a screen.
insert into public.enrolments (student_id, academic_year, grade, grade_id, passed, confirmed_at, source)
select b.student_id, b.academic_year, b.grade, b.grade_id, null, now(), 'backfill'
from enrolment_backfill_years b
where b.academic_year is not null
  and not exists (select 1 from public.enrolments e where e.student_id = b.student_id and (e.academic_year >= b.academic_year or e.source <> 'backfill'))
on conflict (student_id, academic_year) do nothing;

-- Subjects: the learner's current subjects, as 20261203130000 did.
insert into public.enrolment_subjects (student_id, academic_year, subject_id)
select ss.student_id, e.academic_year, ss.subject_id
from public.student_subjects ss
join public.enrolments e on e.student_id = ss.student_id and e.source = 'backfill'
join enrolment_backfill_years b on b.student_id = e.student_id and b.academic_year = e.academic_year
where ss.subject_id is not null
on conflict do nothing;

-- The earlier backfill rows (the year they joined) are replaced by the active year's row.
delete from public.enrolments e
using enrolment_backfill_years b
where e.student_id = b.student_id and e.source = 'backfill' and e.academic_year < b.academic_year
  and exists (select 1 from public.enrolments n where n.student_id = b.student_id and n.academic_year = b.academic_year);

drop table enrolment_backfill_years;
