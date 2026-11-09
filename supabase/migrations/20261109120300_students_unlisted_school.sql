-- Setup required picking a school from public.schools, but the live catalogue
-- is empty, so no learner could get past step 1. Learners whose school is not
-- listed now type its name and province; we match it to an EMIS record later.
-- school_id stays the preferred link once the catalogue is loaded.

alter table public.students
  add column if not exists unlisted_school_name text,
  add column if not exists school_province text;

alter table public.students
  drop constraint if exists students_school_province_check;
alter table public.students
  add constraint students_school_province_check check (
    school_province is null or school_province in (
      'Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo',
      'Mpumalanga', 'North West', 'Northern Cape', 'Western Cape'
    )
  );

alter table public.students
  drop constraint if exists students_unlisted_school_name_length;
alter table public.students
  add constraint students_unlisted_school_name_length check (
    unlisted_school_name is null or char_length(btrim(unlisted_school_name)) between 3 and 160
  );

comment on column public.students.unlisted_school_name is
  'School typed by the learner when it was not in public.schools; to be matched to an EMIS record.';
comment on column public.students.school_province is
  'Province of the learner''s school (drives calendar and preparatory exam timetable).';
