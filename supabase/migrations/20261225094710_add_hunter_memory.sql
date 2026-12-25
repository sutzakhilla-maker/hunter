-- Durable conversation history and owner-controlled long-term memory.
create table if not exists public.hunter_conversations (
  id uuid primary key default gen_random_uuid(),
  owner_key text not null default 'owner' check (owner_key = 'owner'),
  title text not null default 'New conversation' check (char_length(title) between 1 and 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists hunter_conversations_updated_idx
  on public.hunter_conversations (updated_at desc) where archived_at is null;

create table if not exists public.hunter_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.hunter_conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null check (char_length(content) between 1 and 20000),
  created_at timestamptz not null default now()
);
create index if not exists hunter_messages_conversation_idx
  on public.hunter_messages (conversation_id, created_at);

create table if not exists public.hunter_memories (
  id uuid primary key default gen_random_uuid(),
  owner_key text not null default 'owner' check (owner_key = 'owner'),
  content text not null check (char_length(content) between 3 and 1200),
  category text not null default 'context' check (category in ('preference','project','decision','context')),
  importance smallint not null default 3 check (importance between 1 and 5),
  source_conversation_id uuid references public.hunter_conversations(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search_vector tsvector generated always as (to_tsvector('english', coalesce(content,''))) stored
);
create index if not exists hunter_memories_search_idx on public.hunter_memories using gin(search_vector);
create index if not exists hunter_memories_active_idx on public.hunter_memories(active, importance desc, updated_at desc);

create table if not exists public.hunter_memory_settings (
  id smallint primary key default 1 check (id = 1),
  enabled boolean not null default true,
  auto_save boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.hunter_memory_settings(id) values (1) on conflict (id) do nothing;

alter table public.hunter_conversations enable row level security;
alter table public.hunter_messages enable row level security;
alter table public.hunter_memories enable row level security;
alter table public.hunter_memory_settings enable row level security;
revoke all on public.hunter_conversations, public.hunter_messages, public.hunter_memories, public.hunter_memory_settings from anon, authenticated;
grant all on public.hunter_conversations, public.hunter_messages, public.hunter_memories, public.hunter_memory_settings to service_role;

create or replace function public.hunter_search_memories(p_query text, p_limit integer default 6)
returns table(id uuid, content text, category text, importance smallint)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.id, m.content, m.category, m.importance
  from public.hunter_memories m
  where m.active and m.search_vector @@ plainto_tsquery('english', left(coalesce(p_query,''), 500))
  order by ts_rank(m.search_vector, plainto_tsquery('english', left(coalesce(p_query,''), 500))) desc,
           m.importance desc, m.updated_at desc
  limit greatest(1, least(coalesce(p_limit, 6), 12));
$$;
revoke all on function public.hunter_search_memories(text, integer) from public, anon, authenticated;
grant execute on function public.hunter_search_memories(text, integer) to service_role;
