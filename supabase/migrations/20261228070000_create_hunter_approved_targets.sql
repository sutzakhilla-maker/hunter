create table if not exists public.hunter_approved_targets (
  name text primary key check (name ~ '^[A-Za-z0-9_-]{1,48}$'),
  repo_url text not null check (repo_url ~ '^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'),
  approved_at timestamptz not null default now()
);
alter table public.hunter_approved_targets enable row level security;
revoke all on public.hunter_approved_targets from anon, authenticated;
