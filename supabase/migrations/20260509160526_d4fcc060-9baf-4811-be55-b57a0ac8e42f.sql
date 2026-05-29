
-- 1. Block self-escalation on profiles (kyc_status, account_status, email_verified, phone_verified, two_factor_enabled, email, id)
CREATE OR REPLACE FUNCTION public.tg_profiles_block_sensitive_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;
  IF NEW.kyc_status IS DISTINCT FROM OLD.kyc_status
     OR NEW.account_status IS DISTINCT FROM OLD.account_status
     OR NEW.email_verified IS DISTINCT FROM OLD.email_verified
     OR NEW.phone_verified IS DISTINCT FROM OLD.phone_verified
     OR NEW.two_factor_enabled IS DISTINCT FROM OLD.two_factor_enabled
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.id IS DISTINCT FROM OLD.id
  THEN
    RAISE EXCEPTION 'Cannot modify protected profile fields';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_block_sensitive_self_update ON public.profiles;
CREATE TRIGGER profiles_block_sensitive_self_update
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.tg_profiles_block_sensitive_self_update();

-- 2. Restrictive policy: clients cannot UPDATE crypto_withdrawals directly (must go via edge function service-role)
DROP POLICY IF EXISTS "Block direct client updates on withdrawals" ON public.crypto_withdrawals;
CREATE POLICY "Block direct client updates on withdrawals"
ON public.crypto_withdrawals
AS RESTRICTIVE
FOR UPDATE
TO anon, authenticated
USING (false)
WITH CHECK (false);

-- 3. Atomic platform-wallet decrement RPC (used by admin-casino owner_withdraw)
CREATE OR REPLACE FUNCTION public.decrement_platform_wallet(p_chain text, p_amount numeric)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_new numeric;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid amount';
  END IF;
  UPDATE public.platform_wallets
     SET balance = balance - p_amount, updated_at = now()
   WHERE wallet_type = 'hot' AND chain = p_chain AND balance >= p_amount
   RETURNING balance INTO v_new;
  IF v_new IS NULL THEN
    RAISE EXCEPTION 'Insufficient hot wallet balance for chain %', p_chain;
  END IF;
  RETURN v_new;
END;
$$;
REVOKE ALL ON FUNCTION public.decrement_platform_wallet(text, numeric) FROM PUBLIC;

-- 4. Atomic portfolio swap RPC (race-safe)
CREATE OR REPLACE FUNCTION public.atomic_portfolio_swap(
  p_from_token text, p_to_token text, p_from_amount numeric, p_to_amount numeric
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_updated int;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_from_amount <= 0 OR p_to_amount <= 0 THEN RAISE EXCEPTION 'Invalid amount'; END IF;
  IF p_from_token = p_to_token THEN RAISE EXCEPTION 'Cannot swap same token'; END IF;

  UPDATE public.portfolios
     SET amount = amount - p_from_amount, updated_at = now()
   WHERE user_id = v_user AND token_symbol = p_from_token AND amount >= p_from_amount;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Insufficient balance';
  END IF;

  INSERT INTO public.portfolios (user_id, token_symbol, token_name, amount)
  VALUES (v_user, p_to_token, p_to_token, p_to_amount)
  ON CONFLICT (user_id, token_symbol)
  DO UPDATE SET amount = public.portfolios.amount + EXCLUDED.amount, updated_at = now();
END;
$$;

-- 5. Atomic create-portfolio-withdrawal RPC (deducts balance + creates pending tx atomically)
CREATE OR REPLACE FUNCTION public.create_portfolio_withdrawal(
  p_token_symbol text, p_amount numeric
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_updated int;
  v_tx_id uuid;
  v_pending_count int;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Invalid amount'; END IF;

  -- only one pending portfolio withdrawal at a time
  SELECT COUNT(*) INTO v_pending_count
    FROM public.transactions
   WHERE user_id = v_user AND type = 'withdrawal' AND status = 'pending';
  IF v_pending_count > 0 THEN
    RAISE EXCEPTION 'You already have a pending withdrawal';
  END IF;

  UPDATE public.portfolios
     SET amount = amount - p_amount, updated_at = now()
   WHERE user_id = v_user AND token_symbol = p_token_symbol AND amount >= p_amount;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Insufficient balance';
  END IF;

  INSERT INTO public.transactions (user_id, type, from_token, amount, status)
  VALUES (v_user, 'withdrawal', p_token_symbol, p_amount, 'pending')
  RETURNING id INTO v_tx_id;

  RETURN v_tx_id;
END;
$$;
