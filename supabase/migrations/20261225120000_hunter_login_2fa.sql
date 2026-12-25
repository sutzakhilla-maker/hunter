create table if not exists public.hunter_sessions (
  token_hash text primary key,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create table if not exists public.hunter_trusted_devices (
  token_hash text primary key,
  label text not null default 'Trusted browser',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table public.hunter_sessions enable row level security;
alter table public.hunter_trusted_devices enable row level security;
revoke all on public.hunter_sessions from anon, authenticated;
revoke all on public.hunter_trusted_devices from anon, authenticated;
grant all on public.hunter_sessions to service_role;
grant all on public.hunter_trusted_devices to service_role;
create index if not exists hunter_sessions_expiry_idx on public.hunter_sessions(expires_at);
