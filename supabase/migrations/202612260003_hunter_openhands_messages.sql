alter table public.hunter_openhands_sessions
  add column if not exists agent_message text,
  add column if not exists agent_message_id uuid,
  add column if not exists agent_message_ack_id uuid;