alter table public.hunter_jobs drop constraint if exists hunter_jobs_status_check;
alter table public.hunter_jobs
  add constraint hunter_jobs_status_check
  check (status = any (array['queued','awaiting_approval','running','paused','done','failed','rejected']::text[]));