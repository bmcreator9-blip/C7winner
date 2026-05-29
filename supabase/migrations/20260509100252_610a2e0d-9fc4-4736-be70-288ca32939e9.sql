
-- Phase 4: Lock down internal SECURITY DEFINER helpers from direct API access
-- These should only be called by other SECURITY DEFINER functions, triggers, or service_role.

REVOKE EXECUTE ON FUNCTION public.update_casino_balance(uuid, numeric, text, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.update_wallet_balance(uuid, numeric, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.increment_jackpots(numeric) FROM PUBLIC, anon, authenticated;

-- Phase 2: Atomic transfer between trading portfolio and casino wallet (single transaction)
CREATE OR REPLACE FUNCTION public.casino_transfer_atomic(
  p_direction text,
  p_amount numeric
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_portfolio_amt numeric;
  v_casino_balance numeric;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 1000000 THEN
    RAISE EXCEPTION 'Invalid amount';
  END IF;
  IF p_direction NOT IN ('to_casino', 'from_casino') THEN
    RAISE EXCEPTION 'Invalid direction';
  END IF;

  -- Ensure casino wallet exists
  INSERT INTO public.casino_wallets (user_id, balance, currency)
  VALUES (v_user_id, 0, 'USDT')
  ON CONFLICT (user_id, currency) DO NOTHING;

  IF p_direction = 'to_casino' THEN
    -- Lock portfolio row
    SELECT amount INTO v_portfolio_amt
    FROM public.portfolios
    WHERE user_id = v_user_id AND token_symbol = 'USDT'
    FOR UPDATE;

    IF v_portfolio_amt IS NULL OR v_portfolio_amt < p_amount THEN
      RAISE EXCEPTION 'Insufficient trading wallet balance';
    END IF;

    UPDATE public.portfolios
    SET amount = amount - p_amount, updated_at = now()
    WHERE user_id = v_user_id AND token_symbol = 'USDT';

    v_casino_balance := public.update_casino_balance(
      v_user_id, p_amount, 'deposit', NULL, 'Transfer from trading wallet'
    );
  ELSE
    -- from_casino: deduct casino first (it raises if insufficient)
    v_casino_balance := public.update_casino_balance(
      v_user_id, -p_amount, 'withdraw', NULL, 'Transfer to trading wallet'
    );

    INSERT INTO public.portfolios (user_id, token_symbol, amount)
    VALUES (v_user_id, 'USDT', p_amount)
    ON CONFLICT (user_id, token_symbol)
    DO UPDATE SET amount = public.portfolios.amount + EXCLUDED.amount, updated_at = now();
  END IF;

  RETURN v_casino_balance;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.casino_transfer_atomic(text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.casino_transfer_atomic(text, numeric) TO authenticated;
