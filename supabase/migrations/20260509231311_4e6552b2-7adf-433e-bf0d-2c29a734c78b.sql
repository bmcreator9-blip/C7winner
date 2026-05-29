-- Explicit RESTRICTIVE deny policies for sensitive tables

-- phone_auth_secrets: lock down all client access
ALTER TABLE public.phone_auth_secrets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all phone_auth_secrets select"
  ON public.phone_auth_secrets AS RESTRICTIVE FOR SELECT
  TO anon, authenticated USING (false);
CREATE POLICY "deny all phone_auth_secrets insert"
  ON public.phone_auth_secrets AS RESTRICTIVE FOR INSERT
  TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny all phone_auth_secrets update"
  ON public.phone_auth_secrets AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny all phone_auth_secrets delete"
  ON public.phone_auth_secrets AS RESTRICTIVE FOR DELETE
  TO anon, authenticated USING (false);

-- platform_wallet_keys: lock down all client access
ALTER TABLE public.platform_wallet_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all platform_wallet_keys select"
  ON public.platform_wallet_keys AS RESTRICTIVE FOR SELECT
  TO anon, authenticated USING (false);
CREATE POLICY "deny all platform_wallet_keys insert"
  ON public.platform_wallet_keys AS RESTRICTIVE FOR INSERT
  TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny all platform_wallet_keys update"
  ON public.platform_wallet_keys AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny all platform_wallet_keys delete"
  ON public.platform_wallet_keys AS RESTRICTIVE FOR DELETE
  TO anon, authenticated USING (false);

-- admin_pin_credentials: lock down all client access (no policies exist today)
ALTER TABLE public.admin_pin_credentials ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all admin_pin_credentials select"
  ON public.admin_pin_credentials AS RESTRICTIVE FOR SELECT
  TO anon, authenticated USING (false);
CREATE POLICY "deny all admin_pin_credentials insert"
  ON public.admin_pin_credentials AS RESTRICTIVE FOR INSERT
  TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny all admin_pin_credentials update"
  ON public.admin_pin_credentials AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny all admin_pin_credentials delete"
  ON public.admin_pin_credentials AS RESTRICTIVE FOR DELETE
  TO anon, authenticated USING (false);

-- admin_casino_config: explicit anon deny on SELECT
CREATE POLICY "deny anon admin_casino_config select"
  ON public.admin_casino_config AS RESTRICTIVE FOR SELECT
  TO anon USING (false);

-- admin_casino_config: client UPDATE must go through admin-casino edge function (PIN-gated)
CREATE POLICY "deny direct client updates admin_casino_config"
  ON public.admin_casino_config AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny direct client inserts admin_casino_config"
  ON public.admin_casino_config AS RESTRICTIVE FOR INSERT
  TO anon, authenticated WITH CHECK (false);
