-- ============================================================
-- PHASE 1: Fee config + revenue ledger + audit helpers
-- ============================================================

CREATE TABLE IF NOT EXISTS public.platform_fees (
  id text PRIMARY KEY DEFAULT 'default',
  withdrawal_flat numeric NOT NULL DEFAULT 1,
  withdrawal_pct numeric NOT NULL DEFAULT 0.005,
  sports_bet_pct numeric NOT NULL DEFAULT 0.02,
  trading_open_pct numeric NOT NULL DEFAULT 0.001,
  trading_close_pct numeric NOT NULL DEFAULT 0.001,
  deposit_pct numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

INSERT INTO public.platform_fees (id) VALUES ('default') ON CONFLICT DO NOTHING;

ALTER TABLE public.platform_fees ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage platform_fees" ON public.platform_fees
  FOR ALL USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));

-- Per-fee ledger (sibling to existing daily-aggregate platform_revenue table)
CREATE TABLE IF NOT EXISTS public.platform_revenue_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fee_type text NOT NULL,
  user_id uuid,
  reference_id uuid,
  currency text NOT NULL DEFAULT 'USDT',
  amount numeric NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pre_fee_type_created ON public.platform_revenue_entries (fee_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pre_user ON public.platform_revenue_entries (user_id);

ALTER TABLE public.platform_revenue_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read revenue entries" ON public.platform_revenue_entries
  FOR SELECT USING (public.has_role(auth.uid(),'admin'));
-- No INSERT/UPDATE/DELETE policy — only SECURITY DEFINER functions write.

-- ============================================================
-- Helper RPCs
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_public_fees()
RETURNS public.platform_fees
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.platform_fees WHERE id = 'default' LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_platform_fees(
  p_withdrawal_flat numeric,
  p_withdrawal_pct numeric,
  p_sports_bet_pct numeric,
  p_trading_open_pct numeric,
  p_trading_close_pct numeric,
  p_deposit_pct numeric
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_withdrawal_flat < 0 OR p_withdrawal_pct < 0 OR p_withdrawal_pct > 0.5
     OR p_sports_bet_pct < 0 OR p_sports_bet_pct > 0.5
     OR p_trading_open_pct < 0 OR p_trading_open_pct > 0.1
     OR p_trading_close_pct < 0 OR p_trading_close_pct > 0.1
     OR p_deposit_pct < 0 OR p_deposit_pct > 0.5
  THEN RAISE EXCEPTION 'Fee values out of allowed range'; END IF;

  UPDATE public.platform_fees SET
    withdrawal_flat = p_withdrawal_flat,
    withdrawal_pct = p_withdrawal_pct,
    sports_bet_pct = p_sports_bet_pct,
    trading_open_pct = p_trading_open_pct,
    trading_close_pct = p_trading_close_pct,
    deposit_pct = p_deposit_pct,
    updated_at = now(),
    updated_by = auth.uid()
  WHERE id = 'default';

  INSERT INTO public.audit_logs (user_id, event_type, event_details)
  VALUES (auth.uid(), 'admin_action', jsonb_build_object(
    'action','update_platform_fees',
    'withdrawal_flat',p_withdrawal_flat,'withdrawal_pct',p_withdrawal_pct,
    'sports_bet_pct',p_sports_bet_pct,'trading_open_pct',p_trading_open_pct,
    'trading_close_pct',p_trading_close_pct,'deposit_pct',p_deposit_pct
  ));
END $$;

-- Internal audit helper used by other RPCs
CREATE OR REPLACE FUNCTION public._log_audit(
  p_user uuid, p_event text, p_details jsonb DEFAULT NULL, p_amount numeric DEFAULT NULL
) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
  VALUES (p_user, p_event, p_details, p_amount, 'rpc');
$$;

-- User-facing audit reader
CREATE OR REPLACE FUNCTION public.get_my_audit_log(p_limit int DEFAULT 100, p_event_types text[] DEFAULT NULL)
RETURNS TABLE (
  id uuid, event_type text, event_details jsonb, amount numeric,
  ip_address text, user_agent text, created_at timestamptz
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 500 THEN p_limit := 100; END IF;

  RETURN QUERY
  SELECT al.id, al.event_type, al.event_details, al.amount, al.ip_address, al.user_agent, al.created_at
  FROM public.audit_logs al
  WHERE al.user_id = auth.uid()
    AND al.event_type NOT IN ('admin_action')
    AND (p_event_types IS NULL OR al.event_type = ANY(p_event_types))
  ORDER BY al.created_at DESC
  LIMIT p_limit;
END $$;

-- Admin treasury summary
CREATE OR REPLACE FUNCTION public.admin_revenue_summary()
RETURNS TABLE (
  fee_type text, today numeric, week numeric, month numeric, all_time numeric
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN QUERY
  SELECT pre.fee_type,
    COALESCE(SUM(pre.amount) FILTER (WHERE pre.created_at >= date_trunc('day', now())), 0) AS today,
    COALESCE(SUM(pre.amount) FILTER (WHERE pre.created_at >= now() - interval '7 days'), 0) AS week,
    COALESCE(SUM(pre.amount) FILTER (WHERE pre.created_at >= now() - interval '30 days'), 0) AS month,
    COALESCE(SUM(pre.amount), 0) AS all_time
  FROM public.platform_revenue_entries pre
  GROUP BY pre.fee_type
  ORDER BY all_time DESC;
END $$;

-- ============================================================
-- PHASE 2: Wire fees into RPCs
-- ============================================================

CREATE OR REPLACE FUNCTION public.place_sports_bet(p_fixture_id uuid, p_selection text, p_stake numeric)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid := auth.uid();
  v_fix public.sports_fixtures%ROWTYPE;
  v_odds numeric; v_payout numeric; v_bet_id uuid;
  v_fee numeric; v_pct numeric;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_selection NOT IN ('home','draw','away') THEN RAISE EXCEPTION 'Invalid selection'; END IF;
  IF p_stake IS NULL OR p_stake < 1 OR p_stake > 10000 THEN RAISE EXCEPTION 'Stake must be between $1 and $10,000'; END IF;

  SELECT * INTO v_fix FROM public.sports_fixtures WHERE id = p_fixture_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fixture not found'; END IF;
  IF v_fix.status <> 'scheduled' THEN RAISE EXCEPTION 'Betting closed for this fixture'; END IF;
  IF v_fix.start_time <= now() THEN RAISE EXCEPTION 'Match has already started'; END IF;

  v_odds := CASE p_selection WHEN 'home' THEN v_fix.home_odds WHEN 'away' THEN v_fix.away_odds ELSE v_fix.draw_odds END;
  IF v_odds IS NULL OR v_odds <= 1 THEN RAISE EXCEPTION 'Selection unavailable'; END IF;
  v_payout := round((p_stake * v_odds)::numeric, 2);

  SELECT COALESCE(sports_bet_pct, 0) INTO v_pct FROM public.platform_fees WHERE id='default';
  v_fee := round((p_stake * COALESCE(v_pct,0))::numeric, 4);

  PERFORM public.update_casino_balance(
    v_user, -(p_stake + v_fee), 'sports_bet', NULL,
    format('%s vs %s · %s @ %s (fee %s)', v_fix.home_team, v_fix.away_team, p_selection, v_odds, v_fee)
  );

  IF v_fee > 0 THEN
    INSERT INTO public.platform_revenue_entries (fee_type, user_id, currency, amount)
    VALUES ('sports_bet', v_user, 'USDT', v_fee);
  END IF;

  INSERT INTO public.sports_bets (user_id, fixture_id, selection, stake, odds_at_bet, potential_payout)
  VALUES (v_user, p_fixture_id, p_selection, p_stake, v_odds, v_payout)
  RETURNING id INTO v_bet_id;

  PERFORM public._log_audit(v_user, 'sports_bet_placed',
    jsonb_build_object('bet_id',v_bet_id,'fixture_id',p_fixture_id,'selection',p_selection,'odds',v_odds,'fee',v_fee), p_stake);

  RETURN v_bet_id;
END $$;

CREATE OR REPLACE FUNCTION public.open_trading_position(
  p_symbol text, p_position_type text, p_margin numeric, p_leverage integer,
  p_entry_price numeric, p_take_profit numeric DEFAULT NULL, p_stop_loss numeric DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid := auth.uid();
  v_size numeric; v_liq numeric; v_position_id uuid; v_open_count int;
  v_notional numeric; v_fee numeric; v_pct numeric;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_position_type NOT IN ('long','short') THEN RAISE EXCEPTION 'Invalid side'; END IF;
  IF p_leverage NOT IN (1,2,5,10) THEN RAISE EXCEPTION 'Leverage must be 1, 2, 5 or 10'; END IF;
  IF p_margin IS NULL OR p_margin < 1 OR p_margin > 100000 THEN RAISE EXCEPTION 'Margin must be between 1 and 100,000'; END IF;
  IF p_entry_price IS NULL OR p_entry_price <= 0 THEN RAISE EXCEPTION 'Invalid entry price'; END IF;
  IF p_symbol NOT IN ('BTCUSD','ETHUSD','BNBUSD','SOLUSD','XRPUSD','ADAUSD','DOGEUSD','TRXUSD') THEN
    RAISE EXCEPTION 'Unsupported symbol'; END IF;

  SELECT COUNT(*) INTO v_open_count FROM public.trading_positions WHERE user_id = v_user AND status = 'open';
  IF v_open_count >= 10 THEN RAISE EXCEPTION 'Maximum 10 open positions'; END IF;

  IF p_position_type = 'long' THEN
    IF p_take_profit IS NOT NULL AND p_take_profit <= p_entry_price THEN RAISE EXCEPTION 'TP must be above entry for longs'; END IF;
    IF p_stop_loss IS NOT NULL AND p_stop_loss >= p_entry_price THEN RAISE EXCEPTION 'SL must be below entry for longs'; END IF;
    v_liq := p_entry_price * (1 - 0.9 / p_leverage);
  ELSE
    IF p_take_profit IS NOT NULL AND p_take_profit >= p_entry_price THEN RAISE EXCEPTION 'TP must be below entry for shorts'; END IF;
    IF p_stop_loss IS NOT NULL AND p_stop_loss <= p_entry_price THEN RAISE EXCEPTION 'SL must be above entry for shorts'; END IF;
    v_liq := p_entry_price * (1 + 0.9 / p_leverage);
  END IF;

  v_size := (p_margin * p_leverage) / p_entry_price;
  v_notional := p_margin * p_leverage;

  SELECT COALESCE(trading_open_pct, 0) INTO v_pct FROM public.platform_fees WHERE id='default';
  v_fee := round((v_notional * COALESCE(v_pct,0))::numeric, 4);

  PERFORM public.update_casino_balance(
    v_user, -(p_margin + v_fee), 'trade_open', NULL,
    format('Open %s %sx %s @ %s (fee %s)', p_position_type, p_leverage, p_symbol, p_entry_price, v_fee)
  );

  IF v_fee > 0 THEN
    INSERT INTO public.platform_revenue_entries (fee_type, user_id, currency, amount)
    VALUES ('trading_open', v_user, 'USDT', v_fee);
  END IF;

  INSERT INTO public.trading_positions (
    user_id, symbol, position_type, size, entry_price, leverage, margin,
    liquidation_price, status, take_profit, stop_loss
  ) VALUES (
    v_user, p_symbol, p_position_type, v_size, p_entry_price, p_leverage, p_margin,
    v_liq, 'open', p_take_profit, p_stop_loss
  ) RETURNING id INTO v_position_id;

  PERFORM public._log_audit(v_user, 'trade_opened',
    jsonb_build_object('position_id',v_position_id,'symbol',p_symbol,'side',p_position_type,'leverage',p_leverage,'entry',p_entry_price,'fee',v_fee), p_margin);

  RETURN v_position_id;
END $$;

CREATE OR REPLACE FUNCTION public.close_trading_position(p_position_id uuid, p_exit_price numeric)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid := auth.uid();
  v_pos public.trading_positions%ROWTYPE;
  v_pnl numeric; v_settle numeric; v_status text;
  v_notional numeric; v_fee numeric; v_pct numeric;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_exit_price IS NULL OR p_exit_price <= 0 THEN RAISE EXCEPTION 'Invalid exit price'; END IF;

  SELECT * INTO v_pos FROM public.trading_positions WHERE id = p_position_id AND user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Position not found'; END IF;
  IF v_pos.status <> 'open' THEN RAISE EXCEPTION 'Position already closed'; END IF;

  IF v_pos.position_type = 'long' THEN
    v_pnl := (p_exit_price - v_pos.entry_price) * v_pos.size;
  ELSE
    v_pnl := (v_pos.entry_price - p_exit_price) * v_pos.size;
  END IF;

  v_notional := v_pos.margin * v_pos.leverage;
  SELECT COALESCE(trading_close_pct, 0) INTO v_pct FROM public.platform_fees WHERE id='default';
  v_fee := round((v_notional * COALESCE(v_pct,0))::numeric, 4);

  v_settle := GREATEST(0, v_pos.margin + v_pnl - v_fee);

  IF (v_pos.position_type = 'long' AND p_exit_price <= v_pos.liquidation_price)
     OR (v_pos.position_type = 'short' AND p_exit_price >= v_pos.liquidation_price) THEN
    v_status := 'liquidated';
    v_settle := 0;
    v_pnl := -v_pos.margin;
    v_fee := 0; -- no close fee on liquidation
  ELSE
    v_status := 'closed';
  END IF;

  PERFORM set_config('request.is_settlement', '1', true);
  UPDATE public.trading_positions
     SET status = v_status, closed_at = now(), closed_price = p_exit_price,
         realized_pnl = v_pnl, updated_at = now()
   WHERE id = p_position_id;

  IF v_settle > 0 THEN
    PERFORM public.update_casino_balance(
      v_user, v_settle,
      CASE WHEN v_pnl >= 0 THEN 'trade_win' ELSE 'trade_loss' END,
      p_position_id,
      format('Close %s @ %s pnl %s fee %s', v_pos.symbol, p_exit_price, round(v_pnl,2), v_fee)
    );
  END IF;

  IF v_fee > 0 THEN
    INSERT INTO public.platform_revenue_entries (fee_type, user_id, reference_id, currency, amount)
    VALUES ('trading_close', v_user, p_position_id, 'USDT', v_fee);
  END IF;

  PERFORM public._log_audit(v_user, CASE WHEN v_status='liquidated' THEN 'trade_liquidated' ELSE 'trade_closed' END,
    jsonb_build_object('position_id',p_position_id,'exit',p_exit_price,'pnl',v_pnl,'fee',v_fee,'status',v_status), v_settle);

  RETURN v_pnl;
END $$;

-- ============================================================
-- PHASE 3: Audit triggers
-- ============================================================

CREATE OR REPLACE FUNCTION public.tg_audit_casino_bets() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
  VALUES (NEW.user_id,
    CASE WHEN NEW.is_win THEN 'bet_won' ELSE 'bet_lost' END,
    jsonb_build_object('bet_id',NEW.id,'game_type',NEW.game_type,'multiplier',NEW.multiplier,'payout',NEW.payout),
    NEW.bet_amount, 'trigger');
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS audit_casino_bets ON public.casino_bets;
CREATE TRIGGER audit_casino_bets AFTER INSERT ON public.casino_bets
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_casino_bets();

CREATE OR REPLACE FUNCTION public.tg_audit_crypto_withdrawals() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
    VALUES (NEW.user_id, 'withdrawal_request',
      jsonb_build_object('id',NEW.id,'chain',NEW.chain,'to_address',NEW.to_address),
      NEW.amount, 'trigger');
  ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
    VALUES (NEW.user_id,
      CASE WHEN NEW.status = 'approved' THEN 'withdrawal_approved'
           WHEN NEW.status = 'rejected' THEN 'withdrawal_rejected'
           ELSE 'withdrawal_status_changed' END,
      jsonb_build_object('id',NEW.id,'status',NEW.status,'old_status',OLD.status), NEW.amount, 'trigger');
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS audit_crypto_withdrawals ON public.crypto_withdrawals;
CREATE TRIGGER audit_crypto_withdrawals AFTER INSERT OR UPDATE ON public.crypto_withdrawals
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_crypto_withdrawals();

CREATE OR REPLACE FUNCTION public.tg_audit_crypto_deposits() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR (TG_OP='UPDATE' AND NEW.status IS DISTINCT FROM OLD.status) THEN
    INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
    VALUES (NEW.user_id, 'deposit',
      jsonb_build_object('id',NEW.id,'chain',NEW.chain,'tx_hash',NEW.tx_hash,'status',NEW.status),
      NEW.amount, 'trigger');
  END IF;
  RETURN NEW;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='crypto_deposits') THEN
    EXECUTE 'DROP TRIGGER IF EXISTS audit_crypto_deposits ON public.crypto_deposits';
    EXECUTE 'CREATE TRIGGER audit_crypto_deposits AFTER INSERT OR UPDATE ON public.crypto_deposits FOR EACH ROW EXECUTE FUNCTION public.tg_audit_crypto_deposits()';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.tg_audit_casino_wallets() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF abs(COALESCE(NEW.balance,0) - COALESCE(OLD.balance,0)) > 0.01 THEN
    INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
    VALUES (NEW.user_id, 'balance_changed',
      jsonb_build_object('before',OLD.balance,'after',NEW.balance,'currency',NEW.currency),
      NEW.balance - OLD.balance, 'trigger');
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS audit_casino_wallets ON public.casino_wallets;
CREATE TRIGGER audit_casino_wallets AFTER UPDATE OF balance ON public.casino_wallets
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_casino_wallets();

CREATE OR REPLACE FUNCTION public.tg_audit_profiles() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_changes jsonb := '{}'::jsonb;
BEGIN
  IF NEW.full_name IS DISTINCT FROM OLD.full_name THEN
    v_changes := v_changes || jsonb_build_object('full_name', jsonb_build_array(OLD.full_name, NEW.full_name));
  END IF;
  IF NEW.avatar_url IS DISTINCT FROM OLD.avatar_url THEN
    v_changes := v_changes || jsonb_build_object('avatar_url', true);
  END IF;
  IF NEW.telegram_chat_id IS DISTINCT FROM OLD.telegram_chat_id THEN
    v_changes := v_changes || jsonb_build_object('telegram_linked', NEW.telegram_chat_id IS NOT NULL);
  END IF;
  IF v_changes <> '{}'::jsonb THEN
    INSERT INTO public.audit_logs (user_id, event_type, event_details, source)
    VALUES (NEW.id, 'profile_updated', v_changes, 'trigger');
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS audit_profiles ON public.profiles;
CREATE TRIGGER audit_profiles AFTER UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_profiles();