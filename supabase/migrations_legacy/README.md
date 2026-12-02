# Legacy migrations (not applied)

These files were the repo's migration history before 2026-11-09. They never matched
the live database: production was changed through ~40 dashboard migrations whose files
were never committed, and four of these files shared the version `20260810`, which the
Supabase CLI cannot apply.

They are kept for reference only. The source of truth is now
`supabase/migrations/20260908213300_remote_baseline.sql` (schema dumped from the live
project `bqporxmlsodpprtqykgt` on 2026-11-09) plus the storage baseline, followed by
normal timestamped migrations.
