-- Storage baseline captured from the live Fundza project (bqporxmlsodpprtqykgt) on 2026-11-09.
-- The schema dump excludes the managed storage schema, so buckets and policies live here.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('question-papers', 'question-papers', false, 26214400, array['application/pdf','image/jpeg','image/png','image/webp']::text[])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-documents', 'report-documents', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif']::text[])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('student-identity', 'student-identity', false, 10485760, array['image/jpeg','image/png','image/webp']::text[])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Students can delete their identity photos" on storage.objects;
create policy "Students can delete their identity photos" on storage.objects for delete to authenticated
using (((bucket_id = 'student-identity'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

drop policy if exists "Students can delete their profile media" on storage.objects;
create policy "Students can delete their profile media" on storage.objects for delete to authenticated
using (((bucket_id = 'student-identity'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND ((storage.foldername(name))[2] = 'profile'::text)));

drop policy if exists "Students can delete their report documents" on storage.objects;
create policy "Students can delete their report documents" on storage.objects for delete to authenticated
using (((bucket_id = 'report-documents'::text) AND ((storage.foldername(name))[1] = ( SELECT (auth.uid())::text AS uid))));

drop policy if exists "Students can read their identity photos" on storage.objects;
create policy "Students can read their identity photos" on storage.objects for select to authenticated
using (((bucket_id = 'student-identity'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

drop policy if exists "Students can read their profile media" on storage.objects;
create policy "Students can read their profile media" on storage.objects for select to authenticated
using (((bucket_id = 'student-identity'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND ((storage.foldername(name))[2] = 'profile'::text)));

drop policy if exists "Students can read their report documents" on storage.objects;
create policy "Students can read their report documents" on storage.objects for select to authenticated
using (((bucket_id = 'report-documents'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

drop policy if exists "Students can replace their identity photos" on storage.objects;
create policy "Students can replace their identity photos" on storage.objects for update to authenticated
using (((bucket_id = 'student-identity'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)))
with check (((bucket_id = 'student-identity'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

drop policy if exists "Students can replace their profile media" on storage.objects;
create policy "Students can replace their profile media" on storage.objects for update to authenticated
using (((bucket_id = 'student-identity'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND ((storage.foldername(name))[2] = 'profile'::text)))
with check (((bucket_id = 'student-identity'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND ((storage.foldername(name))[2] = 'profile'::text)));

drop policy if exists "Students can update their report documents" on storage.objects;
create policy "Students can update their report documents" on storage.objects for update to authenticated
using (((bucket_id = 'report-documents'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)))
with check (((bucket_id = 'report-documents'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

drop policy if exists "Students can upload their identity photos" on storage.objects;
create policy "Students can upload their identity photos" on storage.objects for insert to authenticated
with check (((bucket_id = 'student-identity'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

drop policy if exists "Students can upload their profile media" on storage.objects;
create policy "Students can upload their profile media" on storage.objects for insert to authenticated
with check (((bucket_id = 'student-identity'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND ((storage.foldername(name))[2] = 'profile'::text)));

drop policy if exists "Students can upload their report documents" on storage.objects;
create policy "Students can upload their report documents" on storage.objects for insert to authenticated
with check (((bucket_id = 'report-documents'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

drop policy if exists "question_papers_storage_delete" on storage.objects;
create policy "question_papers_storage_delete" on storage.objects for delete to authenticated
using (((bucket_id = 'question-papers'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));

drop policy if exists "question_papers_storage_insert" on storage.objects;
create policy "question_papers_storage_insert" on storage.objects for insert to authenticated
with check (((bucket_id = 'question-papers'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));

drop policy if exists "question_papers_storage_select" on storage.objects;
create policy "question_papers_storage_select" on storage.objects for select to authenticated
using (((bucket_id = 'question-papers'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));

