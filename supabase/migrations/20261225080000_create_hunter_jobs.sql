create table if not exists public.hunter_jobs (
  id uuid primary key default gen_random_uuid(),
  target_name text not null check (target_name ~ '^[A-Za-z0-9_-]{1,48}$'),
  instruction text not null check (char_length(instruction) between 1 and 500),
  status text not null default 'queued' check (status in ('queued','running','done','failed','rejected')),
  result text,
  created_at timestamptz not null default now()
);

alter table public.hunter_jobs enable row level security;
revoke all on table public.hunter_jobs from anon, authenticated;
grant all on table public.hunter_jobs to service_role;
