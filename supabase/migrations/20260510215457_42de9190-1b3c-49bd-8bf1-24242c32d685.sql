
-- 1. Revoke EXECUTE on privileged backend helpers from anon + authenticated.
--    These are called only by edge functions / triggers with service_role.
DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.update_wallet_balance(uuid, numeric, text, text)',
    'public.update_casino_balance(uuid, numeric, text, uuid, text)',
    'public.decrement_platform_wallet(text, numeric)',
    'public.increment_jackpots(numeric)',
    'public.log_audit_event(uuid, text, jsonb, text, text)',
    'public.check_hot_wallet_alerts()',
    'public.check_rate_limit(uuid, text, integer, integer)',
    'public.check_bet_rate_limit(uuid)',
    'public.check_withdraw_rate_limit(uuid)',
    'public.list_telegram_recipients(uuid)',
    'public.nextval_user_wallet_index()',
    'public.gen_tx_code()'
  ]
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
  END LOOP;
END$$;

-- 2. Revoke anon access to email queue helpers (keep authenticated since
--    edge functions may forward calls; service_role still works).
REVOKE EXECUTE ON FUNCTION public.enqueue_email(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.read_email_batch(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.delete_email(text, bigint) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.move_to_dlq(text, text, bigint, jsonb) FROM PUBLIC, anon, authenticated;

-- 3. Revoke PUBLIC ACL on trigger functions (they only fire on triggers; no
--    direct caller is needed). This silences linter noise.
REVOKE EXECUTE ON FUNCTION public.tg_profiles_block_sensitive_self_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tg_trading_positions_block_settlement_updates() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_fair_seed_update() FROM PUBLIC, anon, authenticated;

-- 4. email_otps: RLS is on but had no policy. Add explicit deny-all so the
--    intent is recorded; service_role bypasses RLS so OTP send/verify works.
CREATE POLICY "no_direct_access_email_otps"
  ON public.email_otps
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);
