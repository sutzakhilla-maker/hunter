-- Explicit user approval before a queued job can consume Codespace execution.
alter table public.hunter_jobs
  drop constraint if exists hunter_jobs_status_check;
alter table public.hunter_jobs
  add constraint hunter_jobs_status_check
  check (status in ('awaiting_approval','queued','running','done','failed','rejected'));

alter table public.hunter_jobs
  add column if not exists approval_mode text
    check (approval_mode in ('once','always')),
  add column if not exists approval_decided_at timestamptz;

create table if not exists public.hunter_access_grants (
  id boolean primary key default true check (id = true),
  enabled boolean not null default false,
  granted_at timestamptz,
  revoked_at timestamptz
);
insert into public.hunter_access_grants (id, enabled) values (true, false)
on conflict (id) do nothing;

alter table public.hunter_access_grants enable row level security;
revoke all on public.hunter_access_grants from anon, authenticated;
grant all on public.hunter_access_grants to service_role;

-- The worker claims jobs only through this function. One-time approvals are
-- attached to exactly one job; persistent approvals require the active grant.
create or replace function public.claim_hunter_job()
returns setof public.hunter_jobs
language plpgsql
security definer
set search_path = public
as $$
declare claimed public.hunter_jobs;
begin
  select * into claimed
  from public.hunter_jobs j
  where j.status = 'queued'
    and (
      j.approval_mode = 'once'
      or (j.approval_mode = 'always' and exists (
        select 1 from public.hunter_access_grants g where g.id = true and g.enabled = true
      ))
    )
  order by j.created_at asc
  for update skip locked
  limit 1;

  if claimed.id is null then return; end if;
  update public.hunter_jobs set status = 'running'
  where id = claimed.id and status = 'queued'
  returning * into claimed;
  return next claimed;
end;
$$;

revoke all on function public.claim_hunter_job() from public, anon, authenticated;
grant execute on function public.claim_hunter_job() to service_role;
