-- User follow-up instructions for paused native Hunter audits.
-- OpenHands retains its separate persistent session-message channel.
CREATE TABLE IF NOT EXISTS public.hunter_job_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id uuid NOT NULL REFERENCES public.hunter_jobs(id) ON DELETE CASCADE,
    content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
    status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'consumed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    consumed_at timestamptz
);
CREATE INDEX IF NOT EXISTS hunter_job_messages_pending_idx
    ON public.hunter_job_messages (job_id, status, created_at);
ALTER TABLE public.hunter_job_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hunter_job_messages FROM anon, authenticated;
GRANT ALL ON public.hunter_job_messages TO service_role;
