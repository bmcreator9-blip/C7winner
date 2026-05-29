
CREATE OR REPLACE FUNCTION public.casino_wallets_ledger_only()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_flag text;
BEGIN
  v_flag := current_setting('app.ledger_engine', true);
  IF v_flag IS DISTINCT FROM 'on' THEN
    IF NEW.balance         IS DISTINCT FROM OLD.balance
    OR NEW.locked_balance  IS DISTINCT FROM OLD.locked_balance
    OR NEW.total_wagered   IS DISTINCT FROM OLD.total_wagered
    OR NEW.total_won       IS DISTINCT FROM OLD.total_won
    OR NEW.total_deposited IS DISTINCT FROM OLD.total_deposited
    OR NEW.total_withdrawn IS DISTINCT FROM OLD.total_withdrawn
    THEN
      RAISE EXCEPTION 'casino_wallets financial fields are ledger-only. Use apply_ledger_entry.' USING ERRCODE='check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS casino_wallets_ledger_only ON public.casino_wallets;
CREATE TRIGGER casino_wallets_ledger_only
BEFORE UPDATE ON public.casino_wallets
FOR EACH ROW EXECUTE FUNCTION public.casino_wallets_ledger_only();

CREATE OR REPLACE FUNCTION public.casino_wallets_no_seed_balance()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_flag text;
BEGIN
  v_flag := current_setting('app.ledger_engine', true);
  IF v_flag IS DISTINCT FROM 'on' THEN
    IF COALESCE(NEW.balance,0)<>0 OR COALESCE(NEW.locked_balance,0)<>0
    OR COALESCE(NEW.total_wagered,0)<>0 OR COALESCE(NEW.total_won,0)<>0
    OR COALESCE(NEW.total_deposited,0)<>0 OR COALESCE(NEW.total_withdrawn,0)<>0 THEN
      RAISE EXCEPTION 'casino_wallets must seed at zero. Use apply_ledger_entry to credit.' USING ERRCODE='check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS casino_wallets_no_seed_balance ON public.casino_wallets;
CREATE TRIGGER casino_wallets_no_seed_balance
BEFORE INSERT ON public.casino_wallets
FOR EACH ROW EXECUTE FUNCTION public.casino_wallets_no_seed_balance();

-- Patch apply_ledger_entry to mark itself as the ledger engine using set_config.
CREATE OR REPLACE FUNCTION public.apply_ledger_entry(
  p_user_id uuid, p_amount numeric, p_type text, p_reference_id uuid,
  p_idempotency_key text, p_description text DEFAULT NULL, p_game_type text DEFAULT NULL
) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_existing NUMERIC;
  v_before   NUMERIC;
  v_after    NUMERIC;
BEGIN
  PERFORM set_config('app.ledger_engine', 'on', true); -- transaction-local

  IF p_idempotency_key IS NOT NULL THEN
    SELECT balance_after INTO v_existing
      FROM public.casino_transactions WHERE idempotency_key = p_idempotency_key;
    IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

  SELECT balance INTO v_before
    FROM public.casino_wallets WHERE user_id = p_user_id AND currency='USDT' FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.casino_wallets (user_id, balance, currency) VALUES (p_user_id, 0, 'USDT');
    v_before := 0;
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
  VALUES
    (p_user_id, p_amount, p_type, p_reference_id, p_idempotency_key, v_before, v_after, p_description, p_game_type, 'USDT', 'v2');

  -- Bonus wagering accrual (preserved from prior version)
  IF p_type = 'bet' THEN
    UPDATE public.bonus_claims
      SET wagered_so_far = wagered_so_far + ABS(p_amount),
          status = CASE WHEN wagered_so_far + ABS(p_amount) >= wagering_req THEN 'completed' ELSE status END,
          completed_at = CASE WHEN wagered_so_far + ABS(p_amount) >= wagering_req AND completed_at IS NULL THEN now() ELSE completed_at END
      WHERE user_id = p_user_id AND status = 'active';
  END IF;

  RETURN v_after;
END $$;

CREATE OR REPLACE FUNCTION public.rpc_recompute_wallet_from_ledger(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_sum numeric; v_old numeric;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  PERFORM set_config('app.ledger_engine', 'on', true);
  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

  SELECT COALESCE(SUM(amount),0) INTO v_sum FROM public.casino_transactions WHERE user_id = p_user_id;
  SELECT balance INTO v_old FROM public.casino_wallets WHERE user_id=p_user_id AND currency='USDT' FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.casino_wallets (user_id, balance, currency) VALUES (p_user_id, v_sum, 'USDT');
    v_old := 0;
  ELSE
    UPDATE public.casino_wallets SET balance = v_sum, updated_at = now()
    WHERE user_id=p_user_id AND currency='USDT';
  END IF;

  INSERT INTO public.audit_logs (event_type, user_id, event_details, source)
  VALUES ('wallet_recompute_from_ledger', p_user_id,
          jsonb_build_object('old', v_old, 'new', v_sum, 'drift', v_sum - v_old),
          'rpc_recompute_wallet_from_ledger');

  RETURN jsonb_build_object('user_id', p_user_id, 'old_balance', v_old, 'new_balance', v_sum, 'drift', v_sum - v_old);
END $$;

REVOKE ALL ON FUNCTION public.rpc_recompute_wallet_from_ledger(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_recompute_wallet_from_ledger(uuid) TO authenticated;
