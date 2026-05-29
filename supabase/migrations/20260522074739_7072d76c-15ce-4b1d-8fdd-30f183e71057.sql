
-- 1) Extend apply_ledger_entry to update bonus wagering progress on bets
CREATE OR REPLACE FUNCTION public.apply_ledger_entry(
  p_user_id uuid,
  p_amount numeric,
  p_type text,
  p_reference_id uuid,
  p_idempotency_key text,
  p_description text DEFAULT NULL::text,
  p_game_type text DEFAULT NULL::text
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_existing_balance NUMERIC;
  v_balance_before   NUMERIC;
  v_balance_after    NUMERIC;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT balance_after INTO v_existing_balance
    FROM public.casino_transactions
    WHERE idempotency_key = p_idempotency_key;
    IF v_existing_balance IS NOT NULL THEN
      RETURN v_existing_balance;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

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
      total_wagered  = CASE WHEN p_type = 'bet'     THEN total_wagered  + ABS(p_amount) ELSE total_wagered  END,
      total_won      = CASE WHEN p_type = 'win'     THEN total_won      + p_amount      ELSE total_won      END,
      total_deposited= CASE WHEN p_type = 'deposit' THEN COALESCE(total_deposited,0) + p_amount ELSE total_deposited END,
      total_withdrawn= CASE WHEN p_type = 'withdrawal' THEN COALESCE(total_withdrawn,0) + ABS(p_amount) ELSE total_withdrawn END,
      updated_at = now()
  WHERE user_id = p_user_id AND currency = 'USDT';

  INSERT INTO public.casino_transactions
    (user_id, type, amount, currency, reference_id, description,
     balance_before, balance_after, idempotency_key, engine, game_type)
  VALUES
    (p_user_id, p_type, p_amount, 'USDT', p_reference_id, p_description,
     v_balance_before, v_balance_after, p_idempotency_key, 'v2', p_game_type);

  -- NEW: bonus wager progress hook
  IF p_type = 'bet' THEN
    UPDATE public.bonus_claims
    SET wagered_so_far = COALESCE(wagered_so_far, 0) + ABS(p_amount),
        status = CASE
          WHEN COALESCE(wagered_so_far,0) + ABS(p_amount) >= wagering_req THEN 'completed'
          ELSE status
        END,
        completed_at = CASE
          WHEN COALESCE(wagered_so_far,0) + ABS(p_amount) >= wagering_req AND completed_at IS NULL THEN now()
          ELSE completed_at
        END
    WHERE user_id = p_user_id AND status = 'active';

    -- Unlock locked_balance for any claims that just completed
    UPDATE public.casino_wallets w
    SET locked_balance = GREATEST(0, locked_balance - bc.amount)
    FROM public.bonus_claims bc
    WHERE w.user_id = p_user_id
      AND w.currency = 'USDT'
      AND bc.user_id = p_user_id
      AND bc.status = 'completed'
      AND bc.completed_at >= now() - interval '5 seconds';
  END IF;

  RETURN v_balance_after;
END;
$function$;

-- 2) Crash cashout v2 — atomic CAS + credit via apply_ledger_entry
CREATE OR REPLACE FUNCTION public.rpc_crash_cashout_v2(
  p_user_id uuid,
  p_bet_id uuid,
  p_round_id uuid,
  p_mult_at numeric,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_bet         public.crash_bets%ROWTYPE;
  v_round       public.crash_rounds%ROWTYPE;
  v_payout      numeric;
  v_new_balance numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

  -- Idempotent replay
  SELECT balance_after INTO v_new_balance
  FROM public.casino_transactions
  WHERE idempotency_key = p_idempotency_key;
  IF v_new_balance IS NOT NULL THEN
    SELECT * INTO v_bet FROM public.crash_bets WHERE id = p_bet_id;
    RETURN jsonb_build_object(
      'success', true,
      'payout', COALESCE(v_bet.payout, 0),
      'cashout_at', COALESCE(v_bet.cashout_at, p_mult_at),
      'new_balance', v_new_balance,
      'replayed', true
    );
  END IF;

  -- Validate round exists; allow cashout while round is running (status='running'/'waiting')
  SELECT * INTO v_round FROM public.crash_rounds WHERE id = p_round_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: round'; END IF;

  -- If round already crashed, cap multiplier at crash_point
  IF v_round.crashed_at IS NOT NULL AND p_mult_at > v_round.crash_point THEN
    RAISE EXCEPTION 'INVALID: cashout above crash point';
  END IF;

  -- Atomic CAS: only cashout if still pending
  UPDATE public.crash_bets
  SET status = 'cashed',
      cashout_at = p_mult_at,
      payout = bet_amount * p_mult_at
  WHERE id = p_bet_id
    AND user_id = p_user_id
    AND round_id = p_round_id
    AND status = 'pending'
  RETURNING * INTO v_bet;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_PENDING: bet already settled or invalid';
  END IF;

  v_payout := v_bet.payout;

  v_new_balance := public.apply_ledger_entry(
    p_user_id      => p_user_id,
    p_amount       => v_payout,
    p_type         => 'win',
    p_reference_id => p_bet_id,
    p_idempotency_key => p_idempotency_key,
    p_description  => 'Crash cashout @ ' || p_mult_at::text || 'x',
    p_game_type    => 'crash'
  );

  RETURN jsonb_build_object(
    'success', true,
    'payout', v_payout,
    'cashout_at', p_mult_at,
    'new_balance', v_new_balance
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_crash_cashout_v2(uuid,uuid,uuid,numeric,text) TO service_role;

-- 3) Reconcile drift acknowledgement
ALTER TABLE public.convergence_diffs
  ADD COLUMN IF NOT EXISTS acknowledged boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz,
  ADD COLUMN IF NOT EXISTS acknowledged_note text;

CREATE INDEX IF NOT EXISTS idx_convergence_diffs_ack
  ON public.convergence_diffs (acknowledged, detected_at DESC);
