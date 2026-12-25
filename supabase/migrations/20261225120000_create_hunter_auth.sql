create table if not exists public.hunter_auth (
  id integer primary key check (id = 1),
  totp_secret text,
  pending_secret text,
  totp_enabled boolean not null default false,
  failed_attempts integer not null default 0 check (failed_attempts between 0 and 5),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.hunter_auth enable row level security;
revoke all on table public.hunter_auth from anon, authenticated;
grant all on table public.hunter_auth to service_role;
