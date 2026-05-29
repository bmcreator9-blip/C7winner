
-- 1) Withdrawable-balance computation
CREATE OR REPLACE FUNCTION public.rpc_compute_withdrawable(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  w           public.casino_wallets%ROWTYPE;
  v_realized  numeric := 0;
  v_cap       numeric := 0;
  v_withdraw  numeric := 0;
BEGIN
  SELECT * INTO w FROM public.casino_wallets
   WHERE user_id = p_user_id AND currency = 'USDT';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('withdrawable', 0, 'balance', 0, 'reason', 'NO_WALLET');
  END IF;

  -- Realized game profit, capped at 5× real deposits to defeat RTP/seed exploits
  v_realized := GREATEST(0, COALESCE(w.total_won,0) - COALESCE(w.total_wagered,0));
  v_realized := LEAST(v_realized, COALESCE(w.total_deposited,0) * 5);

  v_cap := GREATEST(0, COALESCE(w.total_deposited,0) - COALESCE(w.total_withdrawn,0) + v_realized);
  v_withdraw := LEAST(COALESCE(w.balance,0) - COALESCE(w.locked_balance,0), v_cap);
  v_withdraw := GREATEST(0, v_withdraw);

  RETURN jsonb_build_object(
    'withdrawable', v_withdraw,
    'balance', w.balance,
    'locked', w.locked_balance,
    'cap', v_cap,
    'total_deposited', w.total_deposited,
    'total_withdrawn', w.total_withdrawn,
    'realized_profit', v_realized,
    'quarantine', w.quarantine
  );
END
$$;

GRANT EXECUTE ON FUNCTION public.rpc_compute_withdrawable(uuid) TO authenticated, service_role;

-- 2) Gate the withdrawal RPC
CREATE OR REPLACE FUNCTION public.rpc_request_withdrawal_v2(
  p_amount numeric, p_chain text, p_to_address text, p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
  v_cap_info   JSONB;
  v_withdrawable NUMERIC;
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

  IF v_wallet.quarantine THEN
    RAISE EXCEPTION 'WALLET_QUARANTINED';
  END IF;

  -- New anti-mock-cashout gate
  IF COALESCE(v_wallet.total_deposited,0) <= 0 THEN
    RAISE EXCEPTION 'NO_VERIFIED_DEPOSIT';
  END IF;

  v_cap_info := public.rpc_compute_withdrawable(v_user_id);
  v_withdrawable := (v_cap_info->>'withdrawable')::numeric;

  IF p_amount > v_withdrawable THEN
    RAISE EXCEPTION 'EXCEEDS_WITHDRAWABLE_CAP: max %', v_withdrawable;
  END IF;

  IF v_wallet.balance - v_wallet.locked_balance < p_amount THEN
    RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE_BALANCE';
  END IF;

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

  RETURN jsonb_build_object(
    'success', true,
    'withdrawal_id', v_wd_id,
    'amount', p_amount,
    'fee', v_fee,
    'net_amount', GREATEST(p_amount - v_fee, 0)
  );
END
$$;

-- 3) Quarantine the exploited account
UPDATE public.casino_wallets
SET quarantine = true,
    quarantine_reason = 'mock-funded winnings exceed verified deposits (auto)',
    quarantined_at = now()
WHERE user_id = '647ff510-0385-47e0-978d-28ae43b01ce8'
  AND quarantine = false;
