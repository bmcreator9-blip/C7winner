
CREATE OR REPLACE FUNCTION public.apply_ledger_entry(
  p_user_id uuid, p_amount numeric, p_type text, p_reference_id uuid,
  p_idempotency_key text, p_description text DEFAULT NULL, p_game_type text DEFAULT NULL
) RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_existing numeric; v_before numeric; v_after numeric; v_quar boolean; v_scope text;
BEGIN
  PERFORM set_config('app.ledger_engine', 'on', true);

  -- Map ledger type → breaker scope
  v_scope := CASE p_type
    WHEN 'deposit' THEN 'deposits'
    WHEN 'withdrawal' THEN 'withdrawals'
    WHEN 'bet' THEN 'bets'
    WHEN 'win' THEN 'bets'
    WHEN 'admin_credit' THEN 'admin_credits'
    WHEN 'admin_debit' THEN 'admin_credits'
    ELSE NULL
  END;
  IF v_scope IS NOT NULL THEN PERFORM public.rpc_assert_breaker_closed(v_scope); END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT balance_after INTO v_existing FROM public.casino_transactions WHERE idempotency_key = p_idempotency_key;
    IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

  SELECT balance, quarantine INTO v_before, v_quar
    FROM public.casino_wallets WHERE user_id = p_user_id AND currency='USDT' FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.casino_wallets (user_id, balance, currency) VALUES (p_user_id, 0, 'USDT');
    v_before := 0; v_quar := false;
  END IF;

  IF v_quar AND COALESCE(current_setting('app.containment_bypass', true),'') <> 'on' THEN
    RAISE EXCEPTION 'E_WALLET_QUARANTINED' USING ERRCODE = 'P0001';
  END IF;

  v_after := v_before + p_amount;
  IF v_after < 0 THEN RAISE EXCEPTION 'INSUFFICIENT_BALANCE'; END IF;

  UPDATE public.casino_wallets SET
    balance = v_after,
    total_wagered   = CASE WHEN p_type='bet'      THEN total_wagered + ABS(p_amount) ELSE total_wagered END,
    total_won       = CASE WHEN p_type='win'      THEN total_won + p_amount          ELSE total_won END,
    total_deposited = CASE WHEN p_type='deposit'  THEN COALESCE(total_deposited,0) + p_amount ELSE total_deposited END,
    total_withdrawn = CASE WHEN p_type='withdrawal' THEN COALESCE(total_withdrawn,0) + ABS(p_amount) ELSE total_withdrawn END,
    updated_at = now()
  WHERE user_id = p_user_id AND currency='USDT';

  INSERT INTO public.casino_transactions
    (user_id, amount, type, reference_id, idempotency_key, balance_before, balance_after, description, game_type, currency, engine)
  VALUES (p_user_id, p_amount, p_type, p_reference_id, p_idempotency_key, v_before, v_after, p_description, p_game_type, 'USDT', 'v2');

  IF p_type = 'bet' THEN
    UPDATE public.bonus_claims
      SET wagered_so_far = wagered_so_far + ABS(p_amount),
          status = CASE WHEN wagered_so_far + ABS(p_amount) >= wagering_req THEN 'completed' ELSE status END,
          completed_at = CASE WHEN wagered_so_far + ABS(p_amount) >= wagering_req AND completed_at IS NULL THEN now() ELSE completed_at END
      WHERE user_id = p_user_id AND status = 'active';
  END IF;

  RETURN v_after;
END $$;
