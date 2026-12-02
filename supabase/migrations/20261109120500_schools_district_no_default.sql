-- schools.district defaulted to 'Ehlanzeni' (a Mpumalanga district) and was required,
-- so any school inserted without a district was silently placed in Ehlanzeni.
-- District must come from the EMIS master list for the school's own province.

alter table public.schools alter column district drop default;
alter table public.schools alter column district drop not null;

comment on column public.schools.district is 'Education district from the DBE EMIS master list; null when unknown (never defaulted).';
