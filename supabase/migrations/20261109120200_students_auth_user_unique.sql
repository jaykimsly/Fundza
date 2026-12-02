-- Setup saves the learner with `upsert(..., { onConflict: 'auth_user_id' })`.
-- Postgres can only use a non-partial unique index or constraint for
-- ON CONFLICT (auth_user_id). Production only had two duplicate *partial*
-- unique indexes (WHERE auth_user_id IS NOT NULL), so every "Create Profile"
-- failed with 42P10 and no new learner could finish setup.
-- A plain unique constraint still allows multiple NULLs (NULLs are distinct).

drop index if exists public.students_auth_user_id_unique;
drop index if exists public.students_auth_user_id_unique_idx;

alter table public.students
  add constraint students_auth_user_id_key unique (auth_user_id);
