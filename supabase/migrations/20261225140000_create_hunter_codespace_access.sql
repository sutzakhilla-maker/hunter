-- Codespace access is denied by default. Privileged jobs require a per-job grant or persistent owner approval.
alter table public.hunter_jobs
  add column if not exists access_grant_type text not null default 'none'
  check (access_grant_type in ('none','once','always'));

alter table public.hunter_jobs drop constraint if exists hunter_jobs_status_check;
alter table public.hunter_jobs add constraint hunter_jobs_status_check
  check (status in ('queued','awaiting_approval','running','done','failed','rejected'));

create table if not exists public.hunter_codespace_access (
  id integer primary key check (id = 1),
  mode text not null default 'denied' check (mode in ('denied','always')),
  updated_at timestamptz not null default now()
);
insert into public.hunter_codespace_access (id, mode)
values (1, 'denied') on conflict (id) do nothing;

alter table public.hunter_codespace_access enable row level security;
revoke all on public.hunter_codespace_access from anon, authenticated;
grant all on public.hunter_codespace_access to service_role;
