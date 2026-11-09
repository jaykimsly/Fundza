-- Fundza V2 security hardening.
--
-- 1. question_answers: 20260908_fix_question_answer_read_policy.sql opened the
--    whole table to every authenticated user so the practice bank would load.
--    The same table holds official exam memo answers (content_kind =
--    'historical_exam', linked by source_paper_id), so learners could read
--    memo answers directly through PostgREST during a timed attempt. Limit
--    direct reads to practice questions; exam marking stays server-side.
--
-- 2. student_identity_photos / analysis_jobs: learners could write any storage
--    path into their own rows. Server routes then sign, delete or download that
--    path with the service-role client, which bypasses the per-user storage
--    folder policies. Require every stored path to sit in the learner's own
--    auth.uid() folder.

drop policy if exists "Authenticated users can read question answers" on public.question_answers;

create policy "Authenticated users can read practice question answers"
on public.question_answers
for select
to authenticated
using (
  exists (
    select 1
    from public.questions q
    where q.id = question_answers.question_id
      and q.source_paper_id is null
      and coalesce(q.content_kind, '') <> 'historical_exam'
  )
);

drop policy if exists "Students can create their identity photos" on public.student_identity_photos;
create policy "Students can create their identity photos"
on public.student_identity_photos for insert to authenticated
with check (
  exists (select 1 from public.students s where s.id = student_identity_photos.student_id and s.auth_user_id = (select auth.uid()))
  and photo_one_path like (select auth.uid())::text || '/%'
  and photo_two_path like (select auth.uid())::text || '/%'
);

drop policy if exists "Students can update their identity photos" on public.student_identity_photos;
create policy "Students can update their identity photos"
on public.student_identity_photos for update to authenticated
using (exists (select 1 from public.students s where s.id = student_identity_photos.student_id and s.auth_user_id = (select auth.uid())))
with check (
  exists (select 1 from public.students s where s.id = student_identity_photos.student_id and s.auth_user_id = (select auth.uid()))
  and photo_one_path like (select auth.uid())::text || '/%'
  and photo_two_path like (select auth.uid())::text || '/%'
);

drop policy if exists "Students can create their analysis jobs" on public.analysis_jobs;
create policy "Students can create their analysis jobs"
on public.analysis_jobs for insert to authenticated
with check (
  exists (select 1 from public.students s where s.id = analysis_jobs.student_id and s.auth_user_id = (select auth.uid()))
  and user_id = (select auth.uid())
  and (storage_path is null or storage_path like (select auth.uid())::text || '/%')
);

drop policy if exists "Students can update their analysis jobs" on public.analysis_jobs;
create policy "Students can update their analysis jobs"
on public.analysis_jobs for update to authenticated
using (exists (select 1 from public.students s where s.id = analysis_jobs.student_id and s.auth_user_id = (select auth.uid())))
with check (
  exists (select 1 from public.students s where s.id = analysis_jobs.student_id and s.auth_user_id = (select auth.uid()))
  and (storage_path is null or storage_path like (select auth.uid())::text || '/%')
);
