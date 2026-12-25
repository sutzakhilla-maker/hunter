-- Index the provenance foreign key for conversation deletion and joins.
create index if not exists hunter_memories_source_conversation_idx on public.hunter_memories(source_conversation_id);
