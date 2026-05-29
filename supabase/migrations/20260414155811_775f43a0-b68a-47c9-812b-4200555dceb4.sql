
CREATE TABLE public.platform_wallet_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_address text NOT NULL,
  encrypted_private_key text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_wallet_keys ENABLE ROW LEVEL SECURITY;

-- No policies = no access via anon/authenticated roles.
-- Only service_role (which bypasses RLS) can access this table.
