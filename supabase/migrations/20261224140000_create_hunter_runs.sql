create table if not exists public.hunter_runs (
  id uuid primary key default gen_random_uuid(),
  run_key text not null unique,
  target_name text not null,
  instruction text not null,
  status text not null default 'completed',
  model text,
  model_calls integer not null default 0 check (model_calls >= 0),
  report_path text,
  report_md text not null,
  started_at timestamptz,
  finished_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists hunter_runs_finished_at_idx
  on public.hunter_runs (finished_at desc);

alter table public.hunter_runs enable row level security;

revoke all on table public.hunter_runs from anon, authenticated;
grant all on table public.hunter_runs to service_role;
