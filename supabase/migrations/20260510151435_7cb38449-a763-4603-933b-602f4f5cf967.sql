
-- 1. crypto_withdrawals: restrictive INSERT policy enforcing pending status
CREATE POLICY "client withdrawals must be pending"
ON public.crypto_withdrawals
AS RESTRICTIVE
FOR INSERT
TO anon, authenticated
WITH CHECK (status = 'pending');

-- 2. trading_positions: column-level update privilege + attach guard trigger
REVOKE UPDATE ON public.trading_positions FROM authenticated, anon;
GRANT UPDATE (stop_loss, take_profit) ON public.trading_positions TO authenticated;

DROP TRIGGER IF EXISTS trg_trading_positions_block_settlement_updates ON public.trading_positions;
CREATE TRIGGER trg_trading_positions_block_settlement_updates
BEFORE UPDATE ON public.trading_positions
FOR EACH ROW
EXECUTE FUNCTION public.tg_trading_positions_block_settlement_updates();

-- 3. admin_casino_config: drop plaintext D-ID API key column
ALTER TABLE public.admin_casino_config DROP COLUMN IF EXISTS did_api_key;

-- 4. crash_rounds: remove from realtime publication (server_seed exposure risk)
ALTER PUBLICATION supabase_realtime DROP TABLE public.crash_rounds;

-- 5. Revoke EXECUTE from anon on SECURITY DEFINER functions that require auth
REVOKE EXECUTE ON FUNCTION public.unlink_telegram() FROM anon;
REVOKE EXECUTE ON FUNCTION public.create_telegram_link_token() FROM anon;
REVOKE EXECUTE ON FUNCTION public.consume_telegram_link_token(text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.mark_notification_read(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.atomic_portfolio_swap(text, text, numeric, numeric) FROM anon;
REVOKE EXECUTE ON FUNCTION public.create_portfolio_withdrawal(text, numeric) FROM anon;
REVOKE EXECUTE ON FUNCTION public.broadcast_notification(text, text, text, text, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.decrement_platform_wallet(text, numeric) FROM anon;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, app_role) FROM anon;
REVOKE EXECUTE ON FUNCTION public.update_client_seed(text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.casino_transfer_atomic(text, numeric) FROM anon;
REVOKE EXECUTE ON FUNCTION public.create_stake_with_validation(numeric, numeric, boolean) FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_active_seed_info(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_active_game_session(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.validate_admin_pin_session(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.list_telegram_recipients(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.update_wallet_balance(uuid, numeric, text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.update_casino_balance(uuid, numeric, text, uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.log_audit_event(uuid, text, jsonb, text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(uuid, text, integer, integer) FROM anon;
REVOKE EXECUTE ON FUNCTION public.check_bet_rate_limit(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.check_withdraw_rate_limit(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.check_hot_wallet_alerts() FROM anon;
REVOKE EXECUTE ON FUNCTION public.increment_jackpots(numeric) FROM anon;
REVOKE EXECUTE ON FUNCTION public.nextval_user_wallet_index() FROM anon;
