-- School year, school holidays and public holidays (decision 0039).
--
-- * academic_years: when school starts and ends each year, for learners and for educators.
--   Learner dates match Term 1 start and Term 4 end in school_terms.
-- * school_holidays: DBE school holidays, either a term_break (between terms and over year end)
--   or a special single day (e.g. 26 April 2027).
-- * public_holidays: Public Holidays Act 36 of 1994. observed_date is the Monday when the holiday
--   falls on a Sunday, otherwise the date itself. One-off declared days carry their declaration as source.
-- All three are public reference data: anyone can read, only the service role writes.
-- lib/school-calendar.ts mirrors these rows (ACADEMIC_YEARS, SCHOOL_HOLIDAYS, PUBLIC_HOLIDAYS);
-- tests/school-year.test.mjs fails if the two drift apart.

create table if not exists public.academic_years (
  year integer primary key,
  learners_start date not null,
  learners_end date not null check (learners_end >= learners_start),
  educators_start date not null check (educators_start <= learners_start),
  educators_end date not null check (educators_end >= learners_end),
  source text not null,
  source_url text,
  verified boolean not null default false
);

create table if not exists public.school_holidays (
  id text primary key,
  year integer not null references public.academic_years(year) on delete cascade,
  name text not null,
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  kind text not null check (kind in ('term_break', 'special')),
  source text not null,
  source_url text,
  verified boolean not null default false
);
create index if not exists school_holidays_dates_idx on public.school_holidays (start_date, end_date);

create table if not exists public.public_holidays (
  date date primary key,
  name text not null,
  observed_date date not null check (observed_date >= date),
  source text not null,
  source_url text,
  verified boolean not null default false
);
create index if not exists public_holidays_observed_idx on public.public_holidays (observed_date);

-- RLS: calendar data is public; no policies for insert/update/delete, so only the service role writes.
alter table public.academic_years enable row level security;
alter table public.school_holidays enable row level security;
alter table public.public_holidays enable row level security;

drop policy if exists "Anyone can read academic years" on public.academic_years;
create policy "Anyone can read academic years" on public.academic_years for select using (true);
drop policy if exists "Anyone can read school holidays" on public.school_holidays;
create policy "Anyone can read school holidays" on public.school_holidays for select using (true);
drop policy if exists "Anyone can read public holidays" on public.public_holidays;
create policy "Anyone can read public holidays" on public.public_holidays for select using (true);

-- Seed. Gazette dates in brackets are educator days (educators start two days before learners
-- and finish two days after them).
insert into public.academic_years (year, learners_start, learners_end, educators_start, educators_end, source, source_url, verified) values
  (2026, '2026-01-14', '2026-12-09', '2026-01-12', '2026-12-11', 'DBE 2026 Calendar for Public Schools, Government Notice 5901, Government Gazette 52177 (25 Feb 2025)', 'https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5901.pdf', true),
  (2027, '2027-01-13', '2027-12-08', '2027-01-11', '2027-12-10', 'DBE Published 2027 School Calendar, Government Notice 5902, Government Gazette 52178 (25 Feb 2025)', 'https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5902.pdf', true)
on conflict (year) do update set learners_start = excluded.learners_start, learners_end = excluded.learners_end,
  educators_start = excluded.educators_start, educators_end = excluded.educators_end,
  source = excluded.source, source_url = excluded.source_url, verified = excluded.verified;

-- Term breaks run from the day after a term ends to the day before the next starts (learner dates).
insert into public.school_holidays (id, year, name, start_date, end_date, kind, source, source_url, verified) values
  ('2026-term1-break', 2026, 'Term 1 school holidays', '2026-03-28', '2026-04-07', 'term_break', 'DBE 2026 Calendar for Public Schools, Government Gazette 52177', 'https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5901.pdf', true),
  ('2026-special-06-15', 2026, 'Special school holiday', '2026-06-15', '2026-06-15', 'special', 'DBE 2026 Calendar for Public Schools, Government Gazette 52177', 'https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5901.pdf', true),
  ('2026-term2-break', 2026, 'Mid-year school holidays', '2026-06-27', '2026-07-20', 'term_break', 'DBE 2026 Calendar for Public Schools, Government Gazette 52177', 'https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5901.pdf', true),
  ('2026-term3-break', 2026, 'Term 3 school holidays', '2026-09-24', '2026-10-05', 'term_break', 'DBE 2026 Calendar for Public Schools, Government Gazette 52177', 'https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5901.pdf', true),
  ('2026-year-end-break', 2026, 'Year-end school holidays', '2026-12-10', '2027-01-12', 'term_break', 'DBE 2026 calendar (Gazette 52177, Term 4 ends 9 Dec) and 2027 calendar (Gazette 52178, Term 1 starts 13 Jan)', 'https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5902.pdf', true),
  ('2027-term1-break', 2027, 'Term 1 school holidays', '2027-03-20', '2027-04-05', 'term_break', 'DBE Published 2027 School Calendar, Government Gazette 52178', 'https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5902.pdf', true),
  ('2027-special-04-26', 2027, 'Special school holiday', '2027-04-26', '2027-04-26', 'special', 'DBE Published 2027 School Calendar, Government Gazette 52178', 'https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5902.pdf', true),
  ('2027-term2-break', 2027, 'Mid-year school holidays', '2027-06-26', '2027-07-19', 'term_break', 'DBE Published 2027 School Calendar, Government Gazette 52178', 'https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5902.pdf', true),
  ('2027-term3-break', 2027, 'Term 3 school holidays', '2027-09-23', '2027-10-04', 'term_break', 'DBE Published 2027 School Calendar, Government Gazette 52178', 'https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5902.pdf', true),
  ('2027-year-end-break', 2027, 'Year-end school holidays', '2027-12-09', '2028-01-11', 'term_break', 'DBE 2027 calendar (Gazette 52178, Term 4 ends 8 Dec) and Published 2028 School Calendar (Term 1 starts 12 Jan 2028)', 'https://www.education.gov.za/portals/0/documents/publications/2025/Published%202028%20School%20Calendar.pdf', true)
on conflict (id) do update set year = excluded.year, name = excluded.name, start_date = excluded.start_date, end_date = excluded.end_date,
  kind = excluded.kind, source = excluded.source, source_url = excluded.source_url, verified = excluded.verified;

insert into public.public_holidays (date, name, observed_date, source, source_url, verified) values
  ('2026-01-01', 'New Year''s Day', '2026-01-01', 'Public Holidays Act 36 of 1994; DBE 2026 school calendar (Gazette 52177)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2026-03-21', 'Human Rights Day', '2026-03-21', 'Public Holidays Act 36 of 1994; DBE 2026 school calendar (Gazette 52177)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2026-04-03', 'Good Friday', '2026-04-03', 'Public Holidays Act 36 of 1994; DBE 2026 school calendar (Gazette 52177)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2026-04-06', 'Family Day', '2026-04-06', 'Public Holidays Act 36 of 1994; DBE 2026 school calendar (Gazette 52177)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2026-04-27', 'Freedom Day', '2026-04-27', 'Public Holidays Act 36 of 1994; DBE 2026 school calendar (Gazette 52177)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2026-05-01', 'Workers'' Day', '2026-05-01', 'Public Holidays Act 36 of 1994; DBE 2026 school calendar (Gazette 52177)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2026-06-16', 'Youth Day', '2026-06-16', 'Public Holidays Act 36 of 1994; DBE 2026 school calendar (Gazette 52177)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2026-08-09', 'National Women''s Day', '2026-08-10', 'Public Holidays Act 36 of 1994 (Sunday, observed Monday 10 Aug); DBE 2026 school calendar (Gazette 52177)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2026-09-24', 'Heritage Day', '2026-09-24', 'Public Holidays Act 36 of 1994; DBE 2026 school calendar (Gazette 52177)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2026-11-04', 'Local government elections', '2026-11-04', 'Declared by the President under section 2A of the Public Holidays Act (statement of 15 Sep 2026)', 'https://www.gov.za/news/media-statements/president-cyril-ramaphosa-declares-election-day', true),
  ('2026-12-16', 'Day of Reconciliation', '2026-12-16', 'Public Holidays Act 36 of 1994; DBE 2026 school calendar (Gazette 52177)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2026-12-25', 'Christmas Day', '2026-12-25', 'Public Holidays Act 36 of 1994; DBE 2026 school calendar (Gazette 52177)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2026-12-26', 'Day of Goodwill', '2026-12-26', 'Public Holidays Act 36 of 1994; DBE 2026 school calendar (Gazette 52177)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2027-01-01', 'New Year''s Day', '2027-01-01', 'Public Holidays Act 36 of 1994; DBE 2027 school calendar (Gazette 52178)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2027-03-21', 'Human Rights Day', '2027-03-22', 'Public Holidays Act 36 of 1994 (Sunday, observed Monday 22 Mar); DBE 2027 school calendar (Gazette 52178)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2027-03-26', 'Good Friday', '2027-03-26', 'Public Holidays Act 36 of 1994; DBE 2027 school calendar (Gazette 52178)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2027-03-29', 'Family Day', '2027-03-29', 'Public Holidays Act 36 of 1994; DBE 2027 school calendar (Gazette 52178)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2027-04-27', 'Freedom Day', '2027-04-27', 'Public Holidays Act 36 of 1994; DBE 2027 school calendar (Gazette 52178)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2027-05-01', 'Workers'' Day', '2027-05-01', 'Public Holidays Act 36 of 1994; DBE 2027 school calendar (Gazette 52178)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2027-06-16', 'Youth Day', '2027-06-16', 'Public Holidays Act 36 of 1994; DBE 2027 school calendar (Gazette 52178)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2027-08-09', 'National Women''s Day', '2027-08-09', 'Public Holidays Act 36 of 1994; DBE 2027 school calendar (Gazette 52178)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2027-09-24', 'Heritage Day', '2027-09-24', 'Public Holidays Act 36 of 1994; DBE 2027 school calendar (Gazette 52178)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2027-12-16', 'Day of Reconciliation', '2027-12-16', 'Public Holidays Act 36 of 1994; DBE 2027 school calendar (Gazette 52178)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2027-12-25', 'Christmas Day', '2027-12-25', 'Public Holidays Act 36 of 1994; DBE 2027 school calendar (Gazette 52178)', 'https://www.gov.za/about-sa/public-holidays', true),
  ('2027-12-26', 'Day of Goodwill', '2027-12-27', 'Public Holidays Act 36 of 1994 (Sunday, observed Monday 27 Dec); DBE 2027 school calendar (Gazette 52178)', 'https://www.gov.za/about-sa/public-holidays', true)
on conflict (date) do update set name = excluded.name, observed_date = excluded.observed_date,
  source = excluded.source, source_url = excluded.source_url, verified = excluded.verified;

-- 2026 terms from the gazette. Term 4: learners finish on 9 December (educators on 11 December),
-- which confirms the earlier unverified row. Terms 1-3 let term breaks name the term that follows.
insert into public.school_terms (year, term, start_date, end_date, source, verified) values
  (2026, 1, '2026-01-14', '2026-03-27', 'DBE 2026 Calendar for Public Schools, Government Notice 5901, Government Gazette 52177', true),
  (2026, 2, '2026-04-08', '2026-06-26', 'DBE 2026 Calendar for Public Schools, Government Notice 5901, Government Gazette 52177', true),
  (2026, 3, '2026-07-21', '2026-09-23', 'DBE 2026 Calendar for Public Schools, Government Notice 5901, Government Gazette 52177', true),
  (2026, 4, '2026-10-06', '2026-12-09', 'DBE 2026 Calendar for Public Schools, Government Notice 5901, Government Gazette 52177 (learners finish 9 Dec; educators 11 Dec)', true)
on conflict (year, term) do update set start_date = excluded.start_date, end_date = excluded.end_date, source = excluded.source, verified = excluded.verified;

-- Grades 10 and 11 need a 2027 year-end window so "Year-end exams done" also works next year.
insert into public.assessment_windows (id, name, short_name, kind, grades, start_date, end_date, scope, source, source_url, verified) values
  ('year-end-2027', 'End-of-year school exams 2027', 'Year-end exams', 'year_end', '{10,11}', '2027-11-01', '2027-11-26', 'national', 'Typical Term 4 programme of assessment; schools set exact dates', null, false)
on conflict (id) do nothing;
