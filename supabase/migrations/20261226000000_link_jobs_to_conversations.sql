alter table public.hunter_jobs
  add column if not exists conversation_id uuid references public.hunter_conversations(id) on delete set null;
create index if not exists hunter_jobs_conversation_idx on public.hunter_jobs (conversation_id, created_at);
