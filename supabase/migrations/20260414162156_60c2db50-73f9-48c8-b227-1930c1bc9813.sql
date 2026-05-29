-- Create secure table for admin PIN hash (service-role only)
CREATE TABLE public.admin_pin_credentials (
  id text PRIMARY KEY DEFAULT 'default',
  pin_hash text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_pin_credentials ENABLE ROW LEVEL SECURITY;
-- No policies = only service_role can access

-- Migrate existing pin hash
INSERT INTO public.admin_pin_credentials (id, pin_hash)
SELECT 'default', admin_pin_hash FROM public.admin_casino_config WHERE id = 'default'
ON CONFLICT (id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash;

-- Remove the column from admin_casino_config
ALTER TABLE public.admin_casino_config DROP COLUMN IF EXISTS admin_pin_hash;