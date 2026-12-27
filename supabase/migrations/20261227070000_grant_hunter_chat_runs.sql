-- The chat-run checkpoint table was created without access for the server role.
revoke all on public.hunter_chat_runs from anon, authenticated;
grant select, insert, update, delete on public.hunter_chat_runs to service_role;
