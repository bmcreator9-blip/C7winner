-- Allow 'liquidated' status for trading positions
ALTER TABLE public.trading_positions DROP CONSTRAINT IF EXISTS trading_positions_status_check;
ALTER TABLE public.trading_positions ADD CONSTRAINT trading_positions_status_check
  CHECK (status = ANY (ARRAY['open'::text, 'closed'::text, 'liquidated'::text]));

-- Index for cron scans
CREATE INDEX IF NOT EXISTS idx_trading_positions_open ON public.trading_positions(status, symbol) WHERE status = 'open';

-- Open a leveraged perpetual position. Debits margin from casino wallet.
CREATE OR REPLACE FUNCTION public.open_trading_position(
  p_symbol text,
  p_position_type text,
  p_margin numeric,
  p_leverage integer,
  p_entry_price numeric,
  p_take_profit numeric DEFAULT NULL,
  p_stop_loss numeric DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_size numeric;
  v_liq numeric;
  v_position_id uuid;
  v_open_count int;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_position_type NOT IN ('long','short') THEN RAISE EXCEPTION 'Invalid side'; END IF;
  IF p_leverage NOT IN (1,2,5,10) THEN RAISE EXCEPTION 'Leverage must be 1, 2, 5 or 10'; END IF;
  IF p_margin IS NULL OR p_margin < 1 OR p_margin > 100000 THEN RAISE EXCEPTION 'Margin must be between 1 and 100,000'; END IF;
  IF p_entry_price IS NULL OR p_entry_price <= 0 THEN RAISE EXCEPTION 'Invalid entry price'; END IF;

  -- Symbol whitelist (matches CoinGecko mapping in settle-trading)
  IF p_symbol NOT IN ('BTCUSD','ETHUSD','BNBUSD','SOLUSD','XRPUSD','ADAUSD','DOGEUSD','TRXUSD') THEN
    RAISE EXCEPTION 'Unsupported symbol';
  END IF;

  -- Cap concurrent open positions per user
  SELECT COUNT(*) INTO v_open_count FROM public.trading_positions
   WHERE user_id = v_user AND status = 'open';
  IF v_open_count >= 10 THEN RAISE EXCEPTION 'Maximum 10 open positions'; END IF;

  -- Validate TP/SL direction
  IF p_position_type = 'long' THEN
    IF p_take_profit IS NOT NULL AND p_take_profit <= p_entry_price THEN
      RAISE EXCEPTION 'TP must be above entry for longs';
    END IF;
    IF p_stop_loss IS NOT NULL AND p_stop_loss >= p_entry_price THEN
      RAISE EXCEPTION 'SL must be below entry for longs';
    END IF;
    v_liq := p_entry_price * (1 - 0.9 / p_leverage);
  ELSE
    IF p_take_profit IS NOT NULL AND p_take_profit >= p_entry_price THEN
      RAISE EXCEPTION 'TP must be below entry for shorts';
    END IF;
    IF p_stop_loss IS NOT NULL AND p_stop_loss <= p_entry_price THEN
      RAISE EXCEPTION 'SL must be above entry for shorts';
    END IF;
    v_liq := p_entry_price * (1 + 0.9 / p_leverage);
  END IF;

  -- size = qty in asset units = (margin * leverage) / entry
  v_size := (p_margin * p_leverage) / p_entry_price;

  -- Debit margin from casino wallet (raises if insufficient)
  PERFORM public.update_casino_balance(
    v_user, -p_margin, 'trade_open', NULL,
    format('Open %s %sx %s @ %s', p_position_type, p_leverage, p_symbol, p_entry_price)
  );

  INSERT INTO public.trading_positions (
    user_id, symbol, position_type, size, entry_price, leverage, margin,
    liquidation_price, status, take_profit, stop_loss
  ) VALUES (
    v_user, p_symbol, p_position_type, v_size, p_entry_price, p_leverage, p_margin,
    v_liq, 'open', p_take_profit, p_stop_loss
  ) RETURNING id INTO v_position_id;

  RETURN v_position_id;
END;
$$;

-- Manually close an open position at the given exit price. Credits margin + pnl back to wallet (floored at 0).
CREATE OR REPLACE FUNCTION public.close_trading_position(
  p_position_id uuid,
  p_exit_price numeric
) RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_pos public.trading_positions%ROWTYPE;
  v_pnl numeric;
  v_settle numeric;
  v_status text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_exit_price IS NULL OR p_exit_price <= 0 THEN RAISE EXCEPTION 'Invalid exit price'; END IF;

  SELECT * INTO v_pos FROM public.trading_positions
   WHERE id = p_position_id AND user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Position not found'; END IF;
  IF v_pos.status <> 'open' THEN RAISE EXCEPTION 'Position already closed'; END IF;

  IF v_pos.position_type = 'long' THEN
    v_pnl := (p_exit_price - v_pos.entry_price) * v_pos.size;
  ELSE
    v_pnl := (v_pos.entry_price - p_exit_price) * v_pos.size;
  END IF;

  v_settle := GREATEST(0, v_pos.margin + v_pnl);

  -- Decide liquidated vs closed
  IF (v_pos.position_type = 'long' AND p_exit_price <= v_pos.liquidation_price)
     OR (v_pos.position_type = 'short' AND p_exit_price >= v_pos.liquidation_price) THEN
    v_status := 'liquidated';
    v_settle := 0;
    v_pnl := -v_pos.margin;
  ELSE
    v_status := 'closed';
  END IF;

  -- Bypass user-side block trigger by using service-style update via SECURITY DEFINER + temporarily clearing auth context isn't possible.
  -- Instead the trigger allows admins; for user-driven close we update via raw UPDATE which is blocked.
  -- Workaround: trigger blocks size/entry/leverage/margin/etc updates but allows TP/SL only. We need to bypass.
  -- Use a session-level setting recognized by trigger — easier: drop the row guard for service definer by setting role.
  PERFORM set_config('request.is_settlement', '1', true);
  UPDATE public.trading_positions
     SET status = v_status,
         closed_at = now(),
         closed_price = p_exit_price,
         realized_pnl = v_pnl,
         updated_at = now()
   WHERE id = p_position_id;

  IF v_settle > 0 THEN
    PERFORM public.update_casino_balance(
      v_user, v_settle,
      CASE WHEN v_pnl >= 0 THEN 'trade_win' ELSE 'trade_loss' END,
      p_position_id,
      format('Close %s @ %s pnl %s', v_pos.symbol, p_exit_price, round(v_pnl,2))
    );
  END IF;

  RETURN v_pnl;
END;
$$;

-- Update the user-side guard trigger to allow settlement updates flagged by request.is_settlement
CREATE OR REPLACE FUNCTION public.tg_trading_positions_block_settlement_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- service role / admins / settlement RPCs can update anything
  IF auth.uid() IS NULL
     OR public.has_role(auth.uid(), 'admin')
     OR current_setting('request.is_settlement', true) = '1'
  THEN
    RETURN NEW;
  END IF;

  IF NEW.closed_price IS DISTINCT FROM OLD.closed_price
     OR NEW.realized_pnl IS DISTINCT FROM OLD.realized_pnl
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.liquidation_price IS DISTINCT FROM OLD.liquidation_price
     OR NEW.closed_at IS DISTINCT FROM OLD.closed_at
     OR NEW.entry_price IS DISTINCT FROM OLD.entry_price
     OR NEW.size IS DISTINCT FROM OLD.size
     OR NEW.leverage IS DISTINCT FROM OLD.leverage
     OR NEW.margin IS DISTINCT FROM OLD.margin
     OR NEW.position_type IS DISTINCT FROM OLD.position_type
     OR NEW.symbol IS DISTINCT FROM OLD.symbol
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
  THEN
    RAISE EXCEPTION 'Only stop_loss and take_profit can be modified by users';
  END IF;

  RETURN NEW;
END;
$$;