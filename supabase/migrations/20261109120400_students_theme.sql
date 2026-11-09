-- Learner-selected visual theme (see lib/themes.ts and styles/themes.css).
-- Stored on the profile so the choice follows the learner across devices.

alter table public.students
  add column if not exists theme text not null default 'classroom';

alter table public.students drop constraint if exists students_theme_check;
alter table public.students add constraint students_theme_check check (
  theme in ('classroom', 'cinema', 'nebula', 'midnight', 'arcane', 'matcha',
            'mocha', 'zenith', 'nova', 'pixel', 'pastel', 'elegant')
);

comment on column public.students.theme is 'Visual theme chosen by the learner; ids match lib/themes.ts.';
