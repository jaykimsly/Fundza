-- National school catalogue (DBE EMIS master list), replacing the Mpumalanga-only setup.
--
-- Before: search_schools() only returned schools in the Ehlanzeni district, and the only
-- loader (replace_mp_school_catalog) accepted exactly 1 775 Mpumalanga schools.
-- Data is loaded with scripts/emis/build_schools_sql.py (upsert keyed on EMIS number).

-- EMIS numbers identify a school nationally; the import upserts on them.
drop index if exists public.schools_emis_idx;
alter table public.schools drop constraint if exists schools_emis_number_key;
alter table public.schools add constraint schools_emis_number_key unique (emis_number);

create index if not exists schools_province_idx on public.schools (province);

drop function if exists public.replace_mp_school_catalog(jsonb);

drop function if exists public.search_schools(text, integer, integer);
create or replace function public.search_schools(
  search_term text,
  selected_grade integer default null,
  result_limit integer default 20,
  selected_province text default null
)
returns setof public.schools
language sql
stable
set search_path = public
as $$
  select * from public.schools
  where active = true
    and (selected_province is null or province = selected_province)
    and (selected_grade is null or selected_grade = any(grades_offered))
    and (
      coalesce(btrim(search_term), '') = ''
      or name ilike '%' || btrim(search_term) || '%'
      or emis_number = btrim(search_term)
      or coalesce(town, '') ilike '%' || btrim(search_term) || '%'
      or coalesce(area, '') ilike '%' || btrim(search_term) || '%'
    )
  order by
    case when lower(name) = lower(btrim(search_term)) then 0
         when lower(name) like lower(btrim(search_term)) || '%' then 1
         else 2 end,
    similarity(name, coalesce(search_term, '')) desc,
    name
  limit greatest(1, least(result_limit, 50));
$$;

grant execute on function public.search_schools(text, integer, integer, text) to anon, authenticated, service_role;
