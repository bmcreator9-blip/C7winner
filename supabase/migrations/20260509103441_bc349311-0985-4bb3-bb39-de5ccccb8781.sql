
-- 1. admin_pin_sessions: explicit deny-all client policies (service role bypasses RLS)
DROP POLICY IF EXISTS "deny all select" ON public.admin_pin_sessions;
DROP POLICY IF EXISTS "deny all insert" ON public.admin_pin_sessions;
DROP POLICY IF EXISTS "deny all update" ON public.admin_pin_sessions;
DROP POLICY IF EXISTS "deny all delete" ON public.admin_pin_sessions;

CREATE POLICY "deny all select" ON public.admin_pin_sessions
  AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (false);
CREATE POLICY "deny all insert" ON public.admin_pin_sessions
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny all update" ON public.admin_pin_sessions
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny all delete" ON public.admin_pin_sessions
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- 2. wallet_transactions: remove user INSERT; only service role writes
DROP POLICY IF EXISTS "Users can insert own transactions" ON public.wallet_transactions;

-- 3. realtime.messages: anchored prefix match instead of substring
DROP POLICY IF EXISTS "Users can only access own realtime channels" ON realtime.messages;
CREATE POLICY "Users can only access own realtime channels"
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.topic() LIKE (auth.uid()::text || ':%')
    OR realtime.topic() IN ('public:jackpots', 'public:crash_rounds')
  );

-- 4. Revoke EXECUTE on internal SECURITY DEFINER functions (triggers/helpers not meant to be RPC-called)
REVOKE EXECUTE ON FUNCTION public.validate_casino_wallet_balance() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_two_factor_updated_at() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_wallet() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prevent_last_admin_deletion() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.update_updated_at_column() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.increment_jackpots(numeric) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user_role() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_fair_seed_update() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_game_session() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_updated_at() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.log_audit_event(uuid, text, jsonb, text, text) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(uuid, text, integer, integer) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.update_casino_balance(uuid, numeric, text, uuid, text) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.update_wallet_balance(uuid, numeric, text, text) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_hot_wallet_alerts() FROM anon, authenticated;
