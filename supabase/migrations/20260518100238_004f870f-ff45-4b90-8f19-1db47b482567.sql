CREATE TABLE IF NOT EXISTS public.idempotency_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  endpoint TEXT NOT NULL,
  key TEXT NOT NULL,
  status_code INT NOT NULL DEFAULT 200,
  response JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, endpoint, key)
);

ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;

-- No policies = no access for anon/authenticated; service role bypasses RLS.

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_created_at ON public.idempotency_keys (created_at);

-- Optional cleanup helper (older than 7d)
CREATE OR REPLACE FUNCTION public.cleanup_old_idempotency_keys()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.idempotency_keys WHERE created_at < now() - interval '7 days';
$$;

REVOKE EXECUTE ON FUNCTION public.cleanup_old_idempotency_keys() FROM PUBLIC, anon, authenticated;