CREATE TABLE IF NOT EXISTS public.ai_audit_log (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  caller_fn TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  status INT NOT NULL,
  latency_ms INT NOT NULL,
  prompt_tokens INT,
  completion_tokens INT,
  total_tokens INT,
  user_id UUID,
  request_id TEXT,
  error TEXT,
  fallback_used BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_ai_audit_log_created_at ON public.ai_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_audit_log_caller_fn ON public.ai_audit_log (caller_fn, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_audit_log_provider ON public.ai_audit_log (provider, created_at DESC);

ALTER TABLE public.ai_audit_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ai_audit_log_admin_select"
ON public.ai_audit_log
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "ai_audit_log_no_client_writes"
ON public.ai_audit_log
FOR INSERT
TO authenticated
WITH CHECK (false);