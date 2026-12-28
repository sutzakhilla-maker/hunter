-- Durable evidence metadata for the Hunter job lifecycle.
-- Supabase remains the operational source of truth; Neon remains learning-only.

create table if not exists public.hunter_job_evidence (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.hunter_jobs(id) on delete cascade,
  evidence_type text not null check (evidence_type in
    ('audit_report','source_candidate','simulation_replay','independent_review','fix_verification','worker_event')),
  status text not null default 'recorded',
  title text not null default '',
  artifact_path text,
  blob_pathname text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists hunter_job_evidence_job_created_idx
  on public.hunter_job_evidence(job_id, created_at asc);

create table if not exists public.hunter_simulation_runs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.hunter_jobs(id) on delete cascade,
  provider text not null,
  sandbox_id text,
  target_name text not null,
  target_digest text,
  command jsonb not null default '[]'::jsonb,
  network_policy text not null default 'block_all',
  status text not null check (status in ('executed','not_configured','inconclusive','failed')),
  exit_code integer,
  started_at timestamptz,
  finished_at timestamptz,
  stdout text not null default '',
  stderr text not null default '',
  artifact_path text,
  blob_pathname text,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists hunter_simulation_runs_job_created_idx
  on public.hunter_simulation_runs(job_id, created_at asc);

create table if not exists public.hunter_independent_reviews (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.hunter_jobs(id) on delete cascade,
  finding_ref text,
  reviewer text not null default 'independent_reviewer',
  verdict text not null check (verdict in ('confirmed','rejected','needs_more_evidence')),
  notes text not null default '',
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.hunter_fix_verifications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.hunter_jobs(id) on delete cascade,
  finding_ref text,
  patch_ref text,
  original_reproducer_passed boolean not null default false,
  regressions_passed boolean not null default false,
  patch_scope_matches boolean not null default false,
  independent_review_passed boolean not null default false,
  verdict text not null check (verdict in ('verified','not_verified','inconclusive')),
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.hunter_job_evidence enable row level security;
alter table public.hunter_simulation_runs enable row level security;
alter table public.hunter_independent_reviews enable row level security;
alter table public.hunter_fix_verifications enable row level security;
revoke all on public.hunter_job_evidence, public.hunter_simulation_runs,
  public.hunter_independent_reviews, public.hunter_fix_verifications from anon, authenticated;
grant all on public.hunter_job_evidence, public.hunter_simulation_runs,
  public.hunter_independent_reviews, public.hunter_fix_verifications to service_role;
