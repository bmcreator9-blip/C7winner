
-- 1) Tighten realtime.messages SELECT policy: drop crash_rounds from the public allowlist
DROP POLICY IF EXISTS "Authenticated can read own and public realtime" ON realtime.messages;
CREATE POLICY "Authenticated can read own and public realtime"
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.topic() LIKE (auth.uid()::text || ':%')
    OR realtime.topic() = 'public:jackpots'
  );

-- 2) Explicit deny-all writes for admin_login_attempts (service role bypasses RLS)
CREATE POLICY "deny all insert" ON public.admin_login_attempts
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny all update" ON public.admin_login_attempts
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny all delete" ON public.admin_login_attempts
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- 3) Explicit deny-all writes for wallet_transactions (service role bypasses RLS)
CREATE POLICY "deny all insert" ON public.wallet_transactions
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny all update" ON public.wallet_transactions
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny all delete" ON public.wallet_transactions
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- 4) Explicit deny-all SELECT for non-admins on bonus_campaigns (admin ALL policy still applies)
CREATE POLICY "deny non-admin select" ON public.bonus_campaigns
  AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (has_role(auth.uid(), 'admin'::app_role));
