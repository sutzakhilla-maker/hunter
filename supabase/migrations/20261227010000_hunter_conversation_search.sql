-- Search across all saved conversations with PostgreSQL full-text search.
alter table public.hunter_messages
  add column if not exists search_vector tsvector
  generated always as (to_tsvector('english', coalesce(content, ''))) stored;

create index if not exists hunter_messages_search_idx
  on public.hunter_messages using gin(search_vector);

create or replace function public.hunter_search_conversation_history(p_query text, p_limit integer default 8)
returns table(conversation_id uuid, title text, role text, content text, created_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.conversation_id, c.title, m.role, left(m.content, 3000), m.created_at
  from public.hunter_messages m
  join public.hunter_conversations c on c.id = m.conversation_id
  where c.archived_at is null
    and m.search_vector @@ plainto_tsquery('english', left(coalesce(p_query, ''), 500))
  order by ts_rank(m.search_vector, plainto_tsquery('english', left(coalesce(p_query, ''), 500))) desc,
           m.created_at desc
  limit greatest(1, least(coalesce(p_limit, 8), 12));
$$;

revoke all on function public.hunter_search_conversation_history(text, integer) from public, anon, authenticated;
grant execute on function public.hunter_search_conversation_history(text, integer) to service_role;
