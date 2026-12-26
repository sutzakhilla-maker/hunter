-- Live OpenHands session bridge for Hunter jobs.
create table if not exists public.hunter_openhands_sessions (
  job_id uuid primary key references public.hunter_jobs(id) on delete cascade,
  conversation_id text not null unique,
  status text not null default 'starting',
  events jsonb not null default '[]'::jsonb,
  terminal_command text,
  terminal_request_id uuid,
  terminal_response text,
  terminal_response_id uuid,
  updated_at timestamptz not null default now()
);
alter table public.hunter_openhands_sessions enable row level security;
-- Browser access is exclusively through authenticated Next.js routes using service role.
revoke all on public.hunter_openhands_sessions from anon, authenticated;
