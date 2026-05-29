-- Add admin_pin_hash column to admin_casino_config
ALTER TABLE public.admin_casino_config
ADD COLUMN IF NOT EXISTS admin_pin_hash text;

-- Create admin_login_attempts table for rate limiting
CREATE TABLE IF NOT EXISTS public.admin_login_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  success boolean NOT NULL DEFAULT false,
  ip_address text
);

ALTER TABLE public.admin_login_attempts ENABLE ROW LEVEL SECURITY;

-- Only admins can view attempts (for audit)
CREATE POLICY "Admins can view login attempts"
  ON public.admin_login_attempts
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

-- No direct INSERT/UPDATE/DELETE for clients - only service role via edge functions
-- RLS blocks all non-admin access by default

-- Index for efficient rate limit lookups
CREATE INDEX idx_admin_login_attempts_user_recent
  ON public.admin_login_attempts (user_id, attempted_at DESC);