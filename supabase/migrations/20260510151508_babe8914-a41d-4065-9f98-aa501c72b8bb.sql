
-- Revoke PUBLIC execute and grant only to authenticated for user/admin functions
DO $$
DECLARE r record;
DECLARE fn text;
DECLARE auth_only text[] := ARRAY[
  'unlink_telegram()',
  'create_telegram_link_token()',
  'consume_telegram_link_token(text,text)',
  'mark_notification_read(uuid)',
  'atomic_portfolio_swap(text,text,numeric,numeric)',
  'create_portfolio_withdrawal(text,numeric)',
  'broadcast_notification(text,text,text,text,uuid)',
  'decrement_platform_wallet(text,numeric)',
  'has_role(uuid,app_role)',
  'update_client_seed(text)',
  'casino_transfer_atomic(text,numeric)',
  'create_stake_with_validation(numeric,numeric,boolean)',
  'get_active_seed_info(uuid)',
  'get_active_game_session(uuid)',
  'validate_admin_pin_session(uuid)',
  'list_telegram_recipients(uuid)',
  'update_wallet_balance(uuid,numeric,text,text)',
  'update_casino_balance(uuid,numeric,text,uuid,text)',
  'log_audit_event(uuid,text,jsonb,text,text)',
  'check_rate_limit(uuid,text,integer,integer)',
  'check_bet_rate_limit(uuid)',
  'check_withdraw_rate_limit(uuid)',
  'check_hot_wallet_alerts()',
  'increment_jackpots(numeric)',
  'nextval_user_wallet_index()'
];
BEGIN
  FOREACH fn IN ARRAY auth_only LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', fn);
  END LOOP;
END$$;
