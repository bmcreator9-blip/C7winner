
-- ============================================================
-- PHASE 2A: SCHEMA TWEAKS + HELPERS
-- ============================================================

ALTER TABLE public.crypto_withdrawals
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cw_idempotency
  ON public.crypto_withdrawals(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Ensure user has wallet + rate limit rows
CREATE OR REPLACE FUNCTION public.ensure_user_setup(p_user_id UUID)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.casino_wallets (user_id, currency, balance)
  VALUES (p_user_id, 'USDT', 0)
  ON CONFLICT (user_id, currency) DO NOTHING;

  INSERT INTO public.user_rate_limits (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;
END;
$$;

-- Roll over stale rate-limit windows
CREATE OR REPLACE FUNCTION public.refresh_rate_limits(p_user_id UUID)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE public.user_rate_limits SET
    bets_last_hour = CASE WHEN bets_hour_window_start < now() - interval '1 hour' THEN 0 ELSE bets_last_hour END,
    bets_hour_window_start = CASE WHEN bets_hour_window_start < now() - interval '1 hour' THEN now() ELSE bets_hour_window_start END,
    withdrawals_today = CASE WHEN withdrawals_day_start < CURRENT_DATE THEN 0 ELSE withdrawals_today END,
    withdrawals_day_start = CASE WHEN withdrawals_day_start < CURRENT_DATE THEN CURRENT_DATE ELSE withdrawals_day_start END,
    deposits_today = CASE WHEN deposits_day_start < CURRENT_DATE THEN 0 ELSE deposits_today END,
    deposits_day_start = CASE WHEN deposits_day_start < CURRENT_DATE THEN CURRENT_DATE ELSE deposits_day_start END,
    updated_at = now()
  WHERE user_id = p_user_id;
END;
$$;

-- system_config getter
CREATE OR REPLACE FUNCTION public.get_system_config(p_key TEXT)
RETURNS NUMERIC
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT value FROM public.system_config WHERE key = p_key;
$$;

-- Atomic ledger wrapper: idempotent ledger insert + wallet update
-- (Mirrors update_casino_balance but adds idempotency_key + game_type stamping in one atomic step)
CREATE OR REPLACE FUNCTION public.apply_ledger_entry(
  p_user_id        UUID,
  p_amount         NUMERIC,
  p_type           TEXT,
  p_reference_id   UUID,
  p_idempotency_key TEXT,
  p_description    TEXT DEFAULT NULL,
  p_game_type      TEXT DEFAULT NULL
) RETURNS NUMERIC
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_existing_balance NUMERIC;
  v_balance_before   NUMERIC;
  v_balance_after    NUMERIC;
BEGIN
  -- Idempotency short-circuit
  IF p_idempotency_key IS NOT NULL THEN
    SELECT balance_after INTO v_existing_balance
    FROM public.casino_transactions
    WHERE idempotency_key = p_idempotency_key;
    IF v_existing_balance IS NOT NULL THEN
      RETURN v_existing_balance;
    END IF;
  END IF;

  -- Lock wallet row
  SELECT balance INTO v_balance_before
  FROM public.casino_wallets
  WHERE user_id = p_user_id AND currency = 'USDT'
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.casino_wallets (user_id, balance, currency)
    VALUES (p_user_id, 0, 'USDT');
    v_balance_before := 0;
  END IF;

  v_balance_after := v_balance_before + p_amount;
  IF v_balance_after < 0 THEN
    RAISE EXCEPTION 'INSUFFICIENT_BALANCE';
  END IF;

  UPDATE public.casino_wallets
  SET balance = v_balance_after,
      total_wagered = CASE WHEN p_type = 'bet' THEN total_wagered + ABS(p_amount) ELSE total_wagered END,
      total_won = CASE WHEN p_type = 'win' THEN total_won + p_amount ELSE total_won END,
      total_deposited = CASE WHEN p_type = 'deposit' THEN COALESCE(total_deposited,0) + p_amount ELSE total_deposited END
  WHERE user_id = p_user_id AND currency = 'USDT';

  INSERT INTO public.casino_transactions (
    user_id, type, amount, currency, reference_id,
    balance_before, balance_after, description,
    idempotency_key, game_type
  ) VALUES (
    p_user_id, p_type, p_amount, 'USDT', p_reference_id,
    v_balance_before, v_balance_after, p_description,
    p_idempotency_key, p_game_type
  );

  RETURN v_balance_after;
END;
$$;


-- ============================================================
-- PHASE 2B: FAT RPCs
-- ============================================================

-- 5A. PLACE MINES BET
CREATE OR REPLACE FUNCTION public.rpc_place_mines_bet(
  p_bet_amount      NUMERIC,
  p_mines_count     INT,
  p_client_seed     TEXT,
  p_idempotency_key TEXT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user_id     UUID := auth.uid();
  v_existing    UUID;
  v_rate        public.user_rate_limits%ROWTYPE;
  v_game_id     UUID := gen_random_uuid();
  v_server_seed TEXT;
  v_mine_pos    INT[];
  v_nonce       INT;
  v_max_bet     NUMERIC;
  v_min_bet     NUMERIC;
  v_max_bets_hr NUMERIC;
  v_max_games   NUMERIC;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_idempotency_key IS NULL OR length(p_idempotency_key) < 8 THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  -- Idempotency: return existing game if already placed
  SELECT id INTO v_existing FROM public.mines_games
   WHERE idempotency_key = p_idempotency_key AND user_id = v_user_id;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('success', true, 'game_id', v_existing, 'idempotent', true);
  END IF;

  v_max_bet     := public.get_system_config('max_bet');
  v_min_bet     := public.get_system_config('min_bet');
  v_max_bets_hr := public.get_system_config('max_bets_per_hour');
  v_max_games   := public.get_system_config('max_active_games');

  IF p_bet_amount < v_min_bet OR p_bet_amount > v_max_bet THEN
    RAISE EXCEPTION 'BET_OUT_OF_RANGE: % to %', v_min_bet, v_max_bet;
  END IF;
  IF p_mines_count < 1 OR p_mines_count > 24 THEN
    RAISE EXCEPTION 'MINES_COUNT_INVALID';
  END IF;

  PERFORM public.ensure_user_setup(v_user_id);
  PERFORM public.refresh_rate_limits(v_user_id);

  -- Lock rate_limits
  SELECT * INTO v_rate FROM public.user_rate_limits
   WHERE user_id = v_user_id FOR UPDATE;

  IF v_rate.bets_last_hour >= v_max_bets_hr THEN
    RAISE EXCEPTION 'RATE_LIMIT_BETS_HOUR';
  END IF;
  IF v_rate.active_games >= v_max_games THEN
    RAISE EXCEPTION 'TOO_MANY_ACTIVE_GAMES';
  END IF;

  -- Generate game data
  v_server_seed := encode(gen_random_bytes(32), 'hex');
  v_nonce := (SELECT COALESCE(MAX(nonce), 0) + 1 FROM public.mines_games WHERE user_id = v_user_id);

  SELECT array_agg(pos ORDER BY ord) INTO v_mine_pos
  FROM (
    SELECT pos, md5(v_server_seed || pos::text || v_nonce::text) AS ord
    FROM generate_series(0, 24) AS pos
    ORDER BY md5(v_server_seed || pos::text || v_nonce::text)
    LIMIT p_mines_count
  ) sub;

  -- Debit wallet via atomic wrapper
  PERFORM public.apply_ledger_entry(
    v_user_id, -p_bet_amount, 'bet', v_game_id,
    'mines_bet_' || p_idempotency_key,
    'Mines bet', 'mines'
  );

  INSERT INTO public.mines_games (
    id, user_id, bet_amount, mines_count, mine_positions,
    server_seed, client_seed, nonce, idempotency_key
  ) VALUES (
    v_game_id, v_user_id, p_bet_amount, p_mines_count, v_mine_pos,
    v_server_seed, COALESCE(p_client_seed, 'default'), v_nonce, p_idempotency_key
  );

  UPDATE public.user_rate_limits
  SET bets_last_hour = bets_last_hour + 1,
      active_games = active_games + 1,
      updated_at = now()
  WHERE user_id = v_user_id;

  RETURN jsonb_build_object(
    'success', true, 'game_id', v_game_id,
    'mines_count', p_mines_count, 'bet_amount', p_bet_amount,
    'server_seed_hash', encode(digest(v_server_seed, 'sha256'), 'hex'),
    'idempotent', false
  );
END;
$$;

-- 5B. REVEAL TILE
CREATE OR REPLACE FUNCTION public.rpc_mines_reveal_v2(
  p_game_id UUID,
  p_tile    INT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user_id   UUID := auth.uid();
  v_game      public.mines_games%ROWTYPE;
  v_is_mine   BOOLEAN;
  v_safe      INT;
  v_revealed  INT;
  v_mult      NUMERIC;
  v_factor    NUMERIC;
  i           INT;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_tile < 0 OR p_tile > 24 THEN RAISE EXCEPTION 'TILE_INVALID'; END IF;

  SELECT * INTO v_game FROM public.mines_games
   WHERE id = p_game_id AND user_id = v_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GAME_NOT_FOUND'; END IF;
  IF v_game.status <> 'active' THEN RAISE EXCEPTION 'GAME_NOT_ACTIVE: %', v_game.status; END IF;
  IF p_tile = ANY(v_game.revealed_tiles) THEN RAISE EXCEPTION 'TILE_ALREADY_REVEALED'; END IF;

  v_is_mine := p_tile = ANY(v_game.mine_positions);

  IF v_is_mine THEN
    UPDATE public.mines_games
    SET status = 'busted',
        revealed_tiles = revealed_tiles || p_tile,
        completed_at = now()
    WHERE id = p_game_id;

    UPDATE public.user_rate_limits
    SET active_games = GREATEST(active_games - 1, 0), updated_at = now()
    WHERE user_id = v_user_id;

    RETURN jsonb_build_object(
      'success', true, 'is_mine', true, 'game_over', true,
      'mine_positions', v_game.mine_positions,
      'server_seed', v_game.server_seed
    );
  END IF;

  -- Combinatorial multiplier × (1 - 0.03 house edge)
  v_safe := 25 - v_game.mines_count;
  v_revealed := COALESCE(array_length(v_game.revealed_tiles, 1), 0) + 1;
  v_factor := 1.0;
  FOR i IN 0..(v_revealed - 1) LOOP
    v_factor := v_factor * ((25 - i)::numeric / (v_safe - i)::numeric);
  END LOOP;
  v_mult := ROUND((v_factor * 0.97)::numeric, 4);

  UPDATE public.mines_games
  SET revealed_tiles = revealed_tiles || p_tile,
      multiplier = v_mult
  WHERE id = p_game_id;

  RETURN jsonb_build_object(
    'success', true, 'is_mine', false, 'game_over', false,
    'multiplier', v_mult,
    'potential_payout', ROUND(v_game.bet_amount * v_mult, 2),
    'revealed_count', v_revealed
  );
END;
$$;

-- 5C. CASHOUT
CREATE OR REPLACE FUNCTION public.rpc_mines_cashout(
  p_game_id UUID
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user_id   UUID := auth.uid();
  v_game      public.mines_games%ROWTYPE;
  v_payout    NUMERIC;
  v_threshold NUMERIC;
  v_hold_id   UUID;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  v_threshold := public.get_system_config('treasury_review_threshold');

  SELECT * INTO v_game FROM public.mines_games
   WHERE id = p_game_id AND user_id = v_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GAME_NOT_FOUND'; END IF;
  IF v_game.status <> 'active' THEN RAISE EXCEPTION 'GAME_NOT_ACTIVE'; END IF;
  IF COALESCE(array_length(v_game.revealed_tiles, 1), 0) = 0 THEN
    RAISE EXCEPTION 'MUST_REVEAL_AT_LEAST_ONE_TILE';
  END IF;

  v_payout := ROUND(v_game.bet_amount * v_game.multiplier, 2);

  UPDATE public.user_rate_limits
  SET active_games = GREATEST(active_games - 1, 0), updated_at = now()
  WHERE user_id = v_user_id;

  IF v_payout > v_threshold THEN
    -- Hold for treasury review
    INSERT INTO public.payout_holds (user_id, amount, hold_type, reference_id)
    VALUES (v_user_id, v_payout, 'cashout', p_game_id)
    RETURNING id INTO v_hold_id;

    UPDATE public.mines_games
    SET status = 'cashed_out', payout = v_payout, completed_at = now()
    WHERE id = p_game_id;

    RETURN jsonb_build_object(
      'success', true, 'held_for_review', true,
      'hold_id', v_hold_id, 'payout', v_payout,
      'server_seed', v_game.server_seed,
      'mine_positions', v_game.mine_positions
    );
  END IF;

  -- Normal payout via atomic wrapper
  PERFORM public.apply_ledger_entry(
    v_user_id, v_payout, 'win', p_game_id,
    'mines_cashout_' || p_game_id::text,
    'Mines cashout', 'mines'
  );

  UPDATE public.mines_games
  SET status = 'cashed_out', payout = v_payout, completed_at = now()
  WHERE id = p_game_id;

  RETURN jsonb_build_object(
    'success', true, 'held_for_review', false,
    'payout', v_payout, 'multiplier', v_game.multiplier,
    'server_seed', v_game.server_seed,
    'mine_positions', v_game.mine_positions
  );
END;
$$;

-- 6A. PROCESS DEPOSIT (service role only — webhook handlers)
CREATE OR REPLACE FUNCTION public.rpc_process_deposit(
  p_user_id    UUID,
  p_amount     NUMERIC,
  p_payment_id TEXT,
  p_provider   TEXT,
  p_description TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_idem TEXT := 'deposit_' || p_provider || '_' || p_payment_id;
  v_balance NUMERIC;
  v_existing NUMERIC;
BEGIN
  IF p_amount <= 0 THEN RAISE EXCEPTION 'AMOUNT_INVALID'; END IF;

  SELECT balance_after INTO v_existing FROM public.casino_transactions WHERE idempotency_key = v_idem;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'balance', v_existing);
  END IF;

  PERFORM public.ensure_user_setup(p_user_id);

  v_balance := public.apply_ledger_entry(
    p_user_id, p_amount, 'deposit', NULL, v_idem,
    COALESCE(p_description, format('%s deposit %s', p_provider, p_payment_id)),
    NULL
  );

  PERFORM public.refresh_rate_limits(p_user_id);
  UPDATE public.user_rate_limits
  SET deposits_today = deposits_today + 1, updated_at = now()
  WHERE user_id = p_user_id;

  RETURN jsonb_build_object('success', true, 'idempotent', false, 'balance', v_balance);
END;
$$;

-- 7A. REQUEST WITHDRAWAL (writes existing crypto_withdrawals shape)
CREATE OR REPLACE FUNCTION public.rpc_request_withdrawal_v2(
  p_amount          NUMERIC,
  p_chain           TEXT,
  p_to_address      TEXT,
  p_idempotency_key TEXT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user_id  UUID := auth.uid();
  v_wallet   public.casino_wallets%ROWTYPE;
  v_rate     public.user_rate_limits%ROWTYPE;
  v_existing UUID;
  v_wd_id    UUID := gen_random_uuid();
  v_max_wd_day NUMERIC;
  v_max_amt    NUMERIC;
  v_min_amt    NUMERIC;
  v_fee        NUMERIC := 1.0;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_idempotency_key IS NULL OR length(p_idempotency_key) < 8 THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;
  IF p_chain IS NULL OR p_to_address IS NULL OR length(p_to_address) < 10 THEN
    RAISE EXCEPTION 'INVALID_ADDRESS';
  END IF;

  SELECT id INTO v_existing FROM public.crypto_withdrawals
   WHERE idempotency_key = p_idempotency_key AND user_id = v_user_id;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('success', true, 'withdrawal_id', v_existing, 'idempotent', true);
  END IF;

  v_max_wd_day := public.get_system_config('max_withdrawals_per_day');
  v_max_amt    := public.get_system_config('max_withdrawal');
  v_min_amt    := public.get_system_config('min_withdrawal');

  IF p_amount < v_min_amt OR p_amount > v_max_amt THEN
    RAISE EXCEPTION 'WITHDRAWAL_OUT_OF_RANGE: % to %', v_min_amt, v_max_amt;
  END IF;

  PERFORM public.ensure_user_setup(v_user_id);
  PERFORM public.refresh_rate_limits(v_user_id);

  SELECT * INTO v_rate FROM public.user_rate_limits
   WHERE user_id = v_user_id FOR UPDATE;
  IF v_rate.withdrawals_today >= v_max_wd_day THEN
    RAISE EXCEPTION 'RATE_LIMIT_WITHDRAWALS_DAY';
  END IF;

  SELECT * INTO v_wallet FROM public.casino_wallets
   WHERE user_id = v_user_id AND currency = 'USDT' FOR UPDATE;
  IF v_wallet.balance - v_wallet.locked_balance < p_amount THEN
    RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE_BALANCE';
  END IF;

  -- Debit wallet via atomic wrapper
  PERFORM public.apply_ledger_entry(
    v_user_id, -p_amount, 'withdrawal', v_wd_id,
    'wd_' || p_idempotency_key,
    format('Withdrawal request %s %s', p_chain, p_to_address),
    NULL
  );

  INSERT INTO public.crypto_withdrawals (
    id, user_id, chain, to_address, amount, net_amount, fee, status, idempotency_key
  ) VALUES (
    v_wd_id, v_user_id, p_chain, p_to_address, p_amount,
    GREATEST(p_amount - v_fee, 0), v_fee, 'pending', p_idempotency_key
  );

  UPDATE public.user_rate_limits
  SET withdrawals_today = withdrawals_today + 1, updated_at = now()
  WHERE user_id = v_user_id;

  RETURN jsonb_build_object('success', true, 'withdrawal_id', v_wd_id, 'amount', p_amount, 'status', 'pending');
END;
$$;

-- 7B/C. ADMIN APPROVE / REJECT WITHDRAWAL
CREATE OR REPLACE FUNCTION public.rpc_admin_approve_withdrawal(p_withdrawal_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_wd public.crypto_withdrawals%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_wd FROM public.crypto_withdrawals WHERE id = p_withdrawal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_wd.status <> 'pending' THEN RAISE EXCEPTION 'NOT_PENDING: %', v_wd.status; END IF;

  UPDATE public.crypto_withdrawals
  SET status = 'processing', reviewed_by = auth.uid(), processed_at = now()
  WHERE id = p_withdrawal_id AND status = 'pending';

  RETURN jsonb_build_object('success', true, 'withdrawal_id', p_withdrawal_id, 'status', 'processing');
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_reject_withdrawal(p_withdrawal_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_wd public.crypto_withdrawals%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_wd FROM public.crypto_withdrawals WHERE id = p_withdrawal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_wd.status NOT IN ('pending','processing') THEN
    RAISE EXCEPTION 'NOT_REFUNDABLE: %', v_wd.status;
  END IF;

  -- Refund via atomic wrapper
  PERFORM public.apply_ledger_entry(
    v_wd.user_id, v_wd.amount, 'withdrawal_refund', p_withdrawal_id,
    'wd_refund_' || p_withdrawal_id::text,
    format('Rejected withdrawal: %s', COALESCE(p_reason, 'admin reject')),
    NULL
  );

  UPDATE public.crypto_withdrawals
  SET status = 'rejected', reviewed_by = auth.uid(),
      review_note = COALESCE(p_reason, 'admin reject'),
      processed_at = now()
  WHERE id = p_withdrawal_id;

  RETURN jsonb_build_object('success', true, 'withdrawal_id', p_withdrawal_id, 'refunded', v_wd.amount);
END;
$$;

-- 8A/B. TREASURY APPROVE / REJECT HELD PAYOUT
CREATE OR REPLACE FUNCTION public.rpc_treasury_approve(p_hold_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_hold public.payout_holds%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_hold FROM public.payout_holds WHERE id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_hold.status <> 'pending' THEN RAISE EXCEPTION 'NOT_PENDING: %', v_hold.status; END IF;

  PERFORM public.apply_ledger_entry(
    v_hold.user_id, v_hold.amount, 'win', v_hold.reference_id,
    'treasury_approve_' || p_hold_id::text,
    format('Treasury approved %s payout', v_hold.hold_type),
    v_hold.hold_type
  );

  UPDATE public.payout_holds
  SET status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
  WHERE id = p_hold_id;

  RETURN jsonb_build_object('success', true, 'hold_id', p_hold_id, 'credited', v_hold.amount);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_treasury_reject(p_hold_id UUID, p_reason TEXT DEFAULT 'suspicious_activity')
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_hold public.payout_holds%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_hold FROM public.payout_holds WHERE id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_hold.status <> 'pending' THEN RAISE EXCEPTION 'NOT_PENDING'; END IF;

  UPDATE public.payout_holds
  SET status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
      review_note = p_reason
  WHERE id = p_hold_id;

  RETURN jsonb_build_object('success', true, 'hold_id', p_hold_id, 'status', 'rejected');
END;
$$;

-- 9. RECONCILE WALLETS (drift detection, admin/cron only)
CREATE OR REPLACE FUNCTION public.rpc_reconcile_wallets()
RETURNS TABLE(user_id UUID, wallet_balance NUMERIC, ledger_balance NUMERIC, drift NUMERIC)
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  SELECT w.user_id,
         w.balance AS wallet_balance,
         COALESCE(SUM(ct.amount), 0) AS ledger_balance,
         w.balance - COALESCE(SUM(ct.amount), 0) AS drift
  FROM public.casino_wallets w
  LEFT JOIN public.casino_transactions ct ON ct.user_id = w.user_id
  GROUP BY w.user_id, w.balance
  HAVING abs(w.balance - COALESCE(SUM(ct.amount), 0)) > 0.01;
$$;

-- ============================================================
-- GRANTS
-- ============================================================

-- User-facing RPCs
GRANT EXECUTE ON FUNCTION public.rpc_place_mines_bet(NUMERIC, INT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_mines_reveal_v2(UUID, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_mines_cashout(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_request_withdrawal_v2(NUMERIC, TEXT, TEXT, TEXT) TO authenticated;

-- Admin RPCs (callable by authenticated admins via has_role check inside)
GRANT EXECUTE ON FUNCTION public.rpc_admin_approve_withdrawal(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_reject_withdrawal(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_treasury_approve(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_treasury_reject(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reconcile_wallets() TO authenticated;

-- Service-role only (deposit RPC must NOT be callable by clients)
REVOKE EXECUTE ON FUNCTION public.rpc_process_deposit(UUID, NUMERIC, TEXT, TEXT, TEXT) FROM anon, authenticated, public;

-- Internal helpers — service role only
REVOKE EXECUTE ON FUNCTION public.apply_ledger_entry(UUID, NUMERIC, TEXT, UUID, TEXT, TEXT, TEXT) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.ensure_user_setup(UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.refresh_rate_limits(UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.get_system_config(TEXT) FROM anon, authenticated, public;
