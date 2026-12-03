-- School calendar for 2024 and 2025, plus the end of 2023, so a learner can be replayed from
-- December 2023 (decision 0039: one migration of seed rows per gazetted year).
--
-- * 2024: DBE 2024 School Calendar for Public Schools, Government Notice 2339, Government Gazette 47192 (4 Aug 2022).
-- * 2025: DBE 2025 Calendar for Public Schools, Government Notice 2991, Government Gazette 47972 (31 Jan 2023).
-- * 2023: DBE 2023 School Calendar, Government Notice 1911, Government Gazette 46061 (18 Mar 2022), as amended by
--   the DBE for the 15 December 2023 public holiday (learners close 12 Dec, educators 14 Dec). 2023 is seeded only so
--   the 2023/24 year-end break has a school year; its Term 1 start differs by cluster (inland 11 Jan, coastal 18 Jan),
--   so the 2023 year and Term 1 use inland dates and stay unverified. Earlier 2023 breaks and holidays are not seeded.
-- * One-off public holidays: 15 Dec 2023 (Rugby World Cup) and 29 May 2024 (national and provincial elections),
--   both declared under section 2A of the Public Holidays Act. 27 Dec 2024 was not declared a public holiday.
-- lib/school-calendar.ts mirrors these rows; tests/school-year.test.mjs fails if the two drift apart.

insert into public.academic_years (year, learners_start, learners_end, educators_start, educators_end, source, source_url, verified) values
  (2023, '2023-01-11', '2023-12-12', '2023-01-09', '2023-12-14', 'DBE 2023 School Calendar, Government Notice 1911, Government Gazette 46061 (inland cluster start; coastal learners started 18 Jan), end dates as amended for the 15 Dec 2023 public holiday', 'https://www.education.gov.za/ArchivedDocuments/ArchivedArticles/Amendment-to-the-School-Calendar-dates-for-December-2023-1123.aspx', false),
  (2024, '2024-01-17', '2024-12-11', '2024-01-15', '2024-12-13', 'DBE 2024 School Calendar for Public Schools, Government Notice 2339, Government Gazette 47192 (4 Aug 2022)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  (2025, '2025-01-15', '2025-12-10', '2025-01-13', '2025-12-12', 'DBE 2025 Calendar for Public Schools, Government Notice 2991, Government Gazette 47972 (31 Jan 2023)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true)
on conflict (year) do update set learners_start = excluded.learners_start, learners_end = excluded.learners_end,
  educators_start = excluded.educators_start, educators_end = excluded.educators_end,
  source = excluded.source, source_url = excluded.source_url, verified = excluded.verified;

insert into public.school_terms (year, term, start_date, end_date, source, verified) values
  (2023, 1, '2023-01-11', '2023-03-24', 'DBE 2023 School Calendar, Government Gazette 46061 (inland cluster; coastal 18 Jan - 31 Mar)', false),
  (2023, 2, '2023-04-12', '2023-06-23', 'DBE 2023 School Calendar, Government Gazette 46061', true),
  (2023, 3, '2023-07-18', '2023-09-29', 'DBE 2023 School Calendar, Government Gazette 46061', true),
  (2023, 4, '2023-10-10', '2023-12-12', 'DBE 2023 School Calendar, Government Gazette 46061, amended by the DBE for the 15 Dec 2023 public holiday (learners close 12 Dec; educators 14 Dec)', true),
  (2024, 1, '2024-01-17', '2024-03-20', 'DBE 2024 School Calendar for Public Schools, Government Notice 2339, Government Gazette 47192', true),
  (2024, 2, '2024-04-03', '2024-06-14', 'DBE 2024 School Calendar for Public Schools, Government Notice 2339, Government Gazette 47192', true),
  (2024, 3, '2024-07-09', '2024-09-20', 'DBE 2024 School Calendar for Public Schools, Government Notice 2339, Government Gazette 47192', true),
  (2024, 4, '2024-10-01', '2024-12-11', 'DBE 2024 School Calendar for Public Schools, Government Notice 2339, Government Gazette 47192 (learners finish 11 Dec; educators 13 Dec)', true),
  (2025, 1, '2025-01-15', '2025-03-28', 'DBE 2025 Calendar for Public Schools, Government Notice 2991, Government Gazette 47972', true),
  (2025, 2, '2025-04-08', '2025-06-27', 'DBE 2025 Calendar for Public Schools, Government Notice 2991, Government Gazette 47972', true),
  (2025, 3, '2025-07-22', '2025-10-03', 'DBE 2025 Calendar for Public Schools, Government Notice 2991, Government Gazette 47972', true),
  (2025, 4, '2025-10-13', '2025-12-10', 'DBE 2025 Calendar for Public Schools, Government Notice 2991, Government Gazette 47972 (learners finish 10 Dec; educators 12 Dec)', true)
on conflict (year, term) do update set start_date = excluded.start_date, end_date = excluded.end_date, source = excluded.source, verified = excluded.verified;

-- Term breaks run from the day after a term ends to the day before the next starts (learner dates).
insert into public.school_holidays (id, year, name, start_date, end_date, kind, source, source_url, verified) values
  ('2023-year-end-break', 2023, 'Year-end school holidays', '2023-12-13', '2024-01-16', 'term_break', 'DBE amendment to the 2023 calendar (learners close 12 Dec 2023) and 2024 calendar (Gazette 47192, Term 1 starts 17 Jan)', 'https://www.education.gov.za/ArchivedDocuments/ArchivedArticles/Amendment-to-the-School-Calendar-dates-for-December-2023-1123.aspx', true),
  ('2024-term1-break', 2024, 'Term 1 school holidays', '2024-03-21', '2024-04-02', 'term_break', 'DBE 2024 School Calendar for Public Schools, Government Gazette 47192', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-term2-break', 2024, 'Mid-year school holidays', '2024-06-15', '2024-07-08', 'term_break', 'DBE 2024 School Calendar for Public Schools, Government Gazette 47192', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-term3-break', 2024, 'Term 3 school holidays', '2024-09-21', '2024-09-30', 'term_break', 'DBE 2024 School Calendar for Public Schools, Government Gazette 47192', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-year-end-break', 2024, 'Year-end school holidays', '2024-12-12', '2025-01-14', 'term_break', 'DBE 2024 calendar (Gazette 47192, Term 4 ends 11 Dec) and 2025 calendar (Gazette 47972, Term 1 starts 15 Jan)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-term1-break', 2025, 'Term 1 school holidays', '2025-03-29', '2025-04-07', 'term_break', 'DBE 2025 Calendar for Public Schools, Government Gazette 47972', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-special-04-29', 2025, 'Special school holiday', '2025-04-29', '2025-04-29', 'special', 'DBE 2025 Calendar for Public Schools, Government Gazette 47972', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-special-04-30', 2025, 'Special school holiday', '2025-04-30', '2025-04-30', 'special', 'DBE 2025 Calendar for Public Schools, Government Gazette 47972', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-special-05-02', 2025, 'Special school holiday', '2025-05-02', '2025-05-02', 'special', 'DBE 2025 Calendar for Public Schools, Government Gazette 47972', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-term2-break', 2025, 'Mid-year school holidays', '2025-06-28', '2025-07-21', 'term_break', 'DBE 2025 Calendar for Public Schools, Government Gazette 47972', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-term3-break', 2025, 'Term 3 school holidays', '2025-10-04', '2025-10-12', 'term_break', 'DBE 2025 Calendar for Public Schools, Government Gazette 47972', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-year-end-break', 2025, 'Year-end school holidays', '2025-12-11', '2026-01-13', 'term_break', 'DBE 2025 calendar (Gazette 47972, Term 4 ends 10 Dec) and 2026 calendar (Gazette 52177, Term 1 starts 14 Jan)', 'https://www.gov.za/sites/default/files/gcis_document/202502/52178gon5901.pdf', true)
on conflict (id) do update set year = excluded.year, name = excluded.name, start_date = excluded.start_date, end_date = excluded.end_date,
  kind = excluded.kind, source = excluded.source, source_url = excluded.source_url, verified = excluded.verified;

insert into public.public_holidays (date, name, observed_date, source, source_url, verified) values
  ('2023-12-15', 'Rugby World Cup public holiday', '2023-12-15', 'Declared by the President under section 2A of the Public Holidays Act (notice of 28 Nov 2023)', 'https://www.gov.za/documents/notices/public-holidays-act-declaration-15th-day-december-2023-public-holiday-28-nov-2023', true),
  ('2023-12-16', 'Day of Reconciliation', '2023-12-16', 'Public Holidays Act 36 of 1994; DBE 2023 school calendar (Gazette 46061)', 'https://www.gov.za/sites/default/files/gcis_document/202203/46061gon1911.pdf', true),
  ('2023-12-25', 'Christmas Day', '2023-12-25', 'Public Holidays Act 36 of 1994; DBE 2023 school calendar (Gazette 46061)', 'https://www.gov.za/sites/default/files/gcis_document/202203/46061gon1911.pdf', true),
  ('2023-12-26', 'Day of Goodwill', '2023-12-26', 'Public Holidays Act 36 of 1994; DBE 2023 school calendar (Gazette 46061)', 'https://www.gov.za/sites/default/files/gcis_document/202203/46061gon1911.pdf', true),
  ('2024-01-01', 'New Year''s Day', '2024-01-01', 'Public Holidays Act 36 of 1994; DBE 2024 school calendar (Gazette 47192)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-03-21', 'Human Rights Day', '2024-03-21', 'Public Holidays Act 36 of 1994; DBE 2024 school calendar (Gazette 47192)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-03-29', 'Good Friday', '2024-03-29', 'Public Holidays Act 36 of 1994; DBE 2024 school calendar (Gazette 47192)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-04-01', 'Family Day', '2024-04-01', 'Public Holidays Act 36 of 1994; DBE 2024 school calendar (Gazette 47192)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-04-27', 'Freedom Day', '2024-04-27', 'Public Holidays Act 36 of 1994; DBE 2024 school calendar (Gazette 47192)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-05-01', 'Workers'' Day', '2024-05-01', 'Public Holidays Act 36 of 1994; DBE 2024 school calendar (Gazette 47192)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-05-29', 'National and provincial elections', '2024-05-29', 'Declared by the President under section 2A of the Public Holidays Act, Proclamation Notice 157 of 2024, Government Gazette 50165 (23 Feb 2024)', 'https://www.gov.za/sites/default/files/gcis_document/202402/50165pr157.pdf', true),
  ('2024-06-16', 'Youth Day', '2024-06-17', 'Public Holidays Act 36 of 1994 (Sunday, observed Monday 17 Jun); DBE 2024 school calendar (Gazette 47192)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-08-09', 'National Women''s Day', '2024-08-09', 'Public Holidays Act 36 of 1994; DBE 2024 school calendar (Gazette 47192)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-09-24', 'Heritage Day', '2024-09-24', 'Public Holidays Act 36 of 1994; DBE 2024 school calendar (Gazette 47192)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-12-16', 'Day of Reconciliation', '2024-12-16', 'Public Holidays Act 36 of 1994; DBE 2024 school calendar (Gazette 47192)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-12-25', 'Christmas Day', '2024-12-25', 'Public Holidays Act 36 of 1994; DBE 2024 school calendar (Gazette 47192)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2024-12-26', 'Day of Goodwill', '2024-12-26', 'Public Holidays Act 36 of 1994; DBE 2024 school calendar (Gazette 47192)', 'https://www.gov.za/sites/default/files/gcis_document/202208/47192gon2339.pdf', true),
  ('2025-01-01', 'New Year''s Day', '2025-01-01', 'Public Holidays Act 36 of 1994; DBE 2025 school calendar (Gazette 47972)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-03-21', 'Human Rights Day', '2025-03-21', 'Public Holidays Act 36 of 1994; DBE 2025 school calendar (Gazette 47972)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-04-18', 'Good Friday', '2025-04-18', 'Public Holidays Act 36 of 1994; DBE 2025 school calendar (Gazette 47972)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-04-21', 'Family Day', '2025-04-21', 'Public Holidays Act 36 of 1994; DBE 2025 school calendar (Gazette 47972)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-04-27', 'Freedom Day', '2025-04-28', 'Public Holidays Act 36 of 1994 (Sunday, observed Monday 28 Apr); DBE 2025 school calendar (Gazette 47972)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-05-01', 'Workers'' Day', '2025-05-01', 'Public Holidays Act 36 of 1994; DBE 2025 school calendar (Gazette 47972)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-06-16', 'Youth Day', '2025-06-16', 'Public Holidays Act 36 of 1994; DBE 2025 school calendar (Gazette 47972)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-08-09', 'National Women''s Day', '2025-08-09', 'Public Holidays Act 36 of 1994; DBE 2025 school calendar (Gazette 47972)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-09-24', 'Heritage Day', '2025-09-24', 'Public Holidays Act 36 of 1994; DBE 2025 school calendar (Gazette 47972)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-12-16', 'Day of Reconciliation', '2025-12-16', 'Public Holidays Act 36 of 1994; DBE 2025 school calendar (Gazette 47972)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-12-25', 'Christmas Day', '2025-12-25', 'Public Holidays Act 36 of 1994; DBE 2025 school calendar (Gazette 47972)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true),
  ('2025-12-26', 'Day of Goodwill', '2025-12-26', 'Public Holidays Act 36 of 1994; DBE 2025 school calendar (Gazette 47972)', 'https://www.gov.za/sites/default/files/gcis_document/202302/47972gon2991.pdf', true)
on conflict (date) do update set name = excluded.name, observed_date = excluded.observed_date,
  source = excluded.source, source_url = excluded.source_url, verified = excluded.verified;

-- Grades 10 and 11 year-end exam windows. Schools set the dates, so these are the usual four weeks of
-- November and stay unverified (the UI marks them provisional).
insert into public.assessment_windows (id, name, short_name, kind, grades, start_date, end_date, scope, source, source_url, verified) values
  ('year-end-2023', 'End-of-year school exams 2023', 'Year-end exams', 'year_end', '{10,11}', '2023-11-06', '2023-12-01', 'national', 'Typical Term 4 programme of assessment; schools set exact dates', null, false),
  ('year-end-2024', 'End-of-year school exams 2024', 'Year-end exams', 'year_end', '{10,11}', '2024-11-04', '2024-11-29', 'national', 'Typical Term 4 programme of assessment; schools set exact dates', null, false),
  ('year-end-2025', 'End-of-year school exams 2025', 'Year-end exams', 'year_end', '{10,11}', '2025-11-03', '2025-11-28', 'national', 'Typical Term 4 programme of assessment; schools set exact dates', null, false)
on conflict (id) do nothing;
