-- Additional hardening for the single-owner Hunter workspace.
create table if not exists public.hunter_password_limits (
  fingerprint text primary key,
  failures integer not null default 0 check (failures between 0 and 5),
  window_started_at timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
create table if not exists public.hunter_trusted_devices (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  label text not null default 'Trusted browser',
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create table if not exists public.hunter_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
alter table public.hunter_password_limits enable row level security;
alter table public.hunter_trusted_devices enable row level security;
alter table public.hunter_recovery_codes enable row level security;
revoke all on public.hunter_password_limits, public.hunter_trusted_devices, public.hunter_recovery_codes from anon, authenticated;
grant all on public.hunter_password_limits, public.hunter_trusted_devices, public.hunter_recovery_codes to service_role;

create or replace function public.hunter_password_attempt(p_fingerprint text, p_success boolean)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_row public.hunter_password_limits%rowtype;
begin
  if p_fingerprint is null or length(p_fingerprint) < 32 or length(p_fingerprint) > 128 then
    return false;
  end if;
  if p_success then
    delete from public.hunter_password_limits where fingerprint = p_fingerprint;
    return true;
  end if;
  select * into current_row from public.hunter_password_limits where fingerprint = p_fingerprint for update;
  if found and current_row.locked_until is not null and current_row.locked_until > now() then
    return false;
  end if;
  insert into public.hunter_password_limits(fingerprint, failures, window_started_at, locked_until, updated_at)
  values (p_fingerprint, 1, now(), null, now())
  on conflict (fingerprint) do update set
    failures = case when public.hunter_password_limits.window_started_at < now() - interval '15 minutes'
                    then 1 else least(public.hunter_password_limits.failures + 1, 5) end,
    window_started_at = case when public.hunter_password_limits.window_started_at < now() - interval '15 minutes'
                              then now() else public.hunter_password_limits.window_started_at end,
    locked_until = case
      when public.hunter_password_limits.window_started_at < now() - interval '15 minutes' then null
      when public.hunter_password_limits.failures + 1 >= 5 then now() + interval '15 minutes'
      else null end,
    updated_at = now();
  select * into current_row from public.hunter_password_limits where fingerprint = p_fingerprint;
  return current_row.locked_until is null or current_row.locked_until <= now();
end;
$$;
revoke all on function public.hunter_password_attempt(text, boolean) from public, anon, authenticated;
grant execute on function public.hunter_password_attempt(text, boolean) to service_role;
