create table if not exists public.hunter_chat_profiles (
  id smallint primary key default 1 check (id = 1),
  display_name text not null default 'YOU' check (char_length(display_name) between 1 and 32),
  avatar_path text,
  updated_at timestamptz not null default now()
);
alter table public.hunter_chat_profiles enable row level security;
insert into public.hunter_chat_profiles (id, display_name) values (1, 'YOU') on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hunter-chat-profiles', 'hunter-chat-profiles', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

create table if not exists public.hunter_chat_runs (
  run_id uuid primary key,
  conversation_id uuid references public.hunter_conversations(id) on delete set null,
  user_message text not null check (char_length(user_message) between 1 and 20000),
  messages_json jsonb not null default '[]'::jsonb,
  status text not null default 'queued' check (status in ('queued','running','interrupted','completed','failed')),
  assistant_reply text,
  error_text text,
  attempts integer not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.hunter_chat_runs enable row level security;
