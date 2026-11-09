# School catalogue (DBE EMIS master list)

Fundza's `public.schools` table is loaded from the Department of Basic Education's
national school master list.

- Source: https://www.education.gov.za/Programmes/EMIS/EMISDownloads.aspx → latest quarter → "National".
- Current load: Quarter 3 of 2025 (`National.xlsx`, 8.1 MB, SHA-256 `bd6f9588…f9bf`), 25 527 schools, 77 districts.
- The spreadsheet itself is not committed; download it when refreshing.

## Refresh

```bash
python3 -I scripts/emis/build_schools_sql.py ~/Downloads/National.xlsx /tmp/schools.sql \
  --label "DBE EMIS Masterlist Q3 2025" --source-date 2025-09-30
# local
docker exec -i supabase_db_Fundza psql -U postgres -d postgres -v ON_ERROR_STOP=1 < /tmp/schools.sql
```

The SQL upserts on `emis_number`, so re-running with a newer quarter updates schools in place
and refreshes `education_districts` counts. Requires migration `20261109120600_national_school_catalogue.sql`.

Notes:
- `grades_offered` is derived from the school phase (the master list has no grade list):
  primary R–7, intermediate 4–9, secondary 8–12, combined/special/hospital R–12.
- Schools with status OPEN or PENDING OPEN are `active`.
- Values such as `99`, `Unknown` and `NULL` in the source are stored as null.
