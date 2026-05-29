CREATE OR REPLACE FUNCTION public.rpc_apply_reconciliation(
  p_user_id uuid,
  p_amount numeric,
  p_description text,
  p_reference_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_is_admin boolean;
  v_balance numeric;
  v_new_id uuid;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'E_UNAUTHORIZED';
  END IF;
  SELECT public.has_role(v_caller, 'admin'::app_role) INTO v_is_admin;
  IF NOT COALESCE(v_is_admin, false) THEN
    RAISE EXCEPTION 'E_FORBIDDEN: admin role required';
  END IF;

  IF p_amount IS NULL OR p_amount = 0 THEN
    RAISE EXCEPTION 'E_BAD_AMOUNT';
  END IF;

  PERFORM set_config('app.ledger_engine', 'on', true);
  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

  SELECT balance INTO v_balance
    FROM public.casino_wallets
    WHERE user_id = p_user_id AND currency = 'USDT'
    FOR UPDATE;
  IF NOT FOUND THEN
    v_balance := 0;
  END IF;

  -- Append-only ledger row. Wallet balance is intentionally NOT mutated.
  -- balance_before = balance_after = current wallet, signalling "ledger-only adjustment".
  INSERT INTO public.casino_transactions
    (user_id, amount, type, reference_id, balance_before, balance_after,
     description, currency, engine)
  VALUES
    (p_user_id, p_amount, 'reconciliation', p_reference_id, v_balance, v_balance,
     p_description, 'USDT', 'recon-v1')
  RETURNING id INTO v_new_id;

  INSERT INTO public.admin_financial_actions
    (admin_id, action_type, target_user_id, amount, reason, metadata)
  VALUES
    (v_caller, 'ledger_reconciliation', p_user_id, p_amount,
     COALESCE(p_description, 'ledger reconciliation'),
     jsonb_build_object('tx_id', v_new_id, 'reference_id', p_reference_id, 'wallet_unchanged', true));

  RETURN jsonb_build_object('ok', true, 'tx_id', v_new_id, 'wallet_balance', v_balance);
END $$;

REVOKE ALL ON FUNCTION public.rpc_apply_reconciliation(uuid,numeric,text,uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_apply_reconciliation(uuid,numeric,text,uuid) TO authenticated, service_role;