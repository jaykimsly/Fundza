-- The live analysis_jobs table only allowed the original V1 statuses
-- (pending/processing/done/error). The V2 report pipeline writes
-- queued/extracting/validating/retrying/completed/failed, so every report
-- upload failed at job creation (JOB_CREATE_FAILED). The repo migration that
-- widened this (legacy 20260828_add_persistent_report_analysis_jobs.sql) was
-- never applied to production. Old values stay allowed for compatibility.

alter table public.analysis_jobs drop constraint if exists analysis_jobs_status_check;
alter table public.analysis_jobs add constraint analysis_jobs_status_check check (
  status = any (array[
    'queued', 'processing', 'extracting', 'validating', 'retrying', 'completed', 'failed',
    'pending', 'done', 'error'
  ])
);

alter table public.analysis_jobs alter column status set default 'queued';

-- Stamp completed_at for both the V1 and V2 terminal states.
create or replace function public.set_job_completed() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('done', 'error', 'completed', 'failed')
     and old.status not in ('done', 'error', 'completed', 'failed') then
    new.completed_at = now();
  end if;
  return new;
end;
$$;
