-- ============================================================
-- Table
-- ============================================================
CREATE TABLE IF NOT EXISTS public.payout_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  method text NOT NULL CHECK (method IN ('paypal','upi','bank')),
  amount_usd numeric NOT NULL CHECK (amount_usd > 0),
  fee_usd numeric NOT NULL DEFAULT 0 CHECK (fee_usd >= 0),
  net_usd numeric NOT NULL CHECK (net_usd > 0),
  destination jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','completed','rejected','cancelled')),
  tx_reference text,
  flagged_reason text,
  review_note text,
  reviewed_by uuid,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payout_requests_user_created
  ON public.payout_requests (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payout_requests_status_created
  ON public.payout_requests (status, created_at DESC);

ALTER TABLE public.payout_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own payout requests"
  ON public.payout_requests FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(),'admin'));

CREATE POLICY "Admins update payout requests"
  ON public.payout_requests FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));

-- No direct INSERT/DELETE policies → only SECURITY DEFINER RPCs can write.

CREATE TRIGGER trg_payout_requests_updated_at
  BEFORE UPDATE ON public.payout_requests
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================
-- Create a payout request (called from edge fn after OTP/2FA verified)
-- ============================================================
CREATE OR REPLACE FUNCTION public.create_payout_request(
  p_user_id uuid,
  p_method text,
  p_amount_usd numeric,
  p_destination jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_min numeric;
  v_fee numeric;
  v_net numeric;
  v_balance numeric;
  v_today numeric;
  v_account_age interval;
  v_flag text;
  v_id uuid;
  v_email text;
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'user_id required'; END IF;
  IF p_method NOT IN ('paypal','upi','bank') THEN RAISE EXCEPTION 'Invalid method'; END IF;
  IF p_amount_usd IS NULL OR p_amount_usd <= 0 THEN RAISE EXCEPTION 'Invalid amount'; END IF;
  IF p_destination IS NULL OR jsonb_typeof(p_destination) <> 'object' THEN
    RAISE EXCEPTION 'Invalid destination';
  END IF;

  -- Per-method limits + fees
  IF p_method = 'paypal' THEN
    v_min := 20; v_fee := 0.25;
    v_email := lower(trim(p_destination->>'email'));
    IF v_email IS NULL OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
      RAISE EXCEPTION 'Invalid PayPal email';
    END IF;
    p_destination := jsonb_build_object('email', v_email);
  ELSIF p_method = 'upi' THEN
    v_min := 10; v_fee := 0;
    IF (p_destination->>'upi_id') IS NULL OR (p_destination->>'upi_id') !~ '^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$' THEN
      RAISE EXCEPTION 'Invalid UPI ID';
    END IF;
    p_destination := jsonb_build_object('upi_id', lower(trim(p_destination->>'upi_id')));
  ELSE -- bank
    v_min := 50; v_fee := 2;
    IF (p_destination->>'account_number') IS NULL
       OR (p_destination->>'ifsc') IS NULL
       OR (p_destination->>'account_holder') IS NULL THEN
      RAISE EXCEPTION 'Bank details incomplete';
    END IF;
  END IF;

  IF p_amount_usd < v_min THEN
    RAISE EXCEPTION 'Minimum withdrawal is $%', v_min;
  END IF;
  IF p_amount_usd > 5000 THEN
    RAISE EXCEPTION 'Maximum per request is $5000';
  END IF;

  v_net := round((p_amount_usd - v_fee)::numeric, 2);
  IF v_net <= 0 THEN RAISE EXCEPTION 'Amount too small after fee'; END IF;

  -- Daily cap across all withdrawal types
  SELECT
    COALESCE((SELECT SUM(amount_usd) FROM public.payout_requests
      WHERE user_id = p_user_id
        AND status <> 'rejected' AND status <> 'cancelled'
        AND created_at > now() - interval '24 hours'), 0)
    +
    COALESCE((SELECT SUM(amount) FROM public.crypto_withdrawals
      WHERE user_id = p_user_id
        AND status <> 'rejected'
        AND created_at > now() - interval '24 hours'), 0)
  INTO v_today;
  IF v_today + p_amount_usd > 5000 THEN
    RAISE EXCEPTION 'Daily withdrawal cap of $5000 reached';
  END IF;

  -- Balance check + atomic debit (raises 'Insufficient balance')
  PERFORM public.update_casino_balance(
    p_user_id,
    -p_amount_usd,
    'withdraw',
    NULL,
    format('%s payout request', p_method)
  );

  -- Account-age hold
  SELECT now() - created_at INTO v_account_age
    FROM public.profiles WHERE id = p_user_id;
  IF v_account_age IS NOT NULL AND v_account_age < interval '24 hours' THEN
    v_flag := 'new_account_hold';
  END IF;
  IF p_amount_usd > 1000 THEN
    v_flag := COALESCE(v_flag, '') ||
      CASE WHEN v_flag IS NULL THEN '' ELSE ',' END || 'large_amount';
  END IF;

  INSERT INTO public.payout_requests
    (user_id, method, amount_usd, fee_usd, net_usd, destination, status, flagged_reason)
  VALUES
    (p_user_id, p_method, p_amount_usd, v_fee, v_net, p_destination,
     'pending', v_flag)
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs(user_id, event_type, event_details, amount, source)
  VALUES (p_user_id, 'payout_requested',
    jsonb_build_object('id', v_id, 'method', p_method, 'flag', v_flag),
    p_amount_usd, 'rpc');

  SELECT balance INTO v_balance FROM public.casino_wallets
   WHERE user_id = p_user_id AND currency = 'USDT';

  RETURN jsonb_build_object(
    'id', v_id,
    'status', 'pending',
    'fee', v_fee,
    'net', v_net,
    'flagged_reason', v_flag,
    'balance', v_balance
  );
END;
$$;

-- ============================================================
-- Cancel a pending payout request → refund
-- ============================================================
CREATE OR REPLACE FUNCTION public.cancel_payout_request(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row public.payout_requests%ROWTYPE;
  v_balance numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT * INTO v_row FROM public.payout_requests
   WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found'; END IF;
  IF v_row.user_id <> auth.uid() AND NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF v_row.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending requests can be cancelled';
  END IF;

  v_balance := public.update_casino_balance(
    v_row.user_id, v_row.amount_usd, 'withdrawal_refund', v_row.id,
    format('Cancelled %s payout', v_row.method)
  );

  UPDATE public.payout_requests
     SET status = 'cancelled', processed_at = now()
   WHERE id = p_id;

  INSERT INTO public.audit_logs(user_id, event_type, event_details, amount, source)
  VALUES (auth.uid(), 'payout_cancelled',
    jsonb_build_object('id', p_id, 'by', auth.uid()),
    v_row.amount_usd, 'rpc');

  RETURN jsonb_build_object('ok', true, 'balance', v_balance);
END;
$$;

-- ============================================================
-- Admin: approve / complete / reject
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_resolve_payout(
  p_id uuid,
  p_action text,
  p_tx_reference text DEFAULT NULL,
  p_reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row public.payout_requests%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_action NOT IN ('approve','complete','reject') THEN
    RAISE EXCEPTION 'Invalid action';
  END IF;

  SELECT * INTO v_row FROM public.payout_requests
   WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found'; END IF;
  IF v_row.status IN ('completed','rejected','cancelled') THEN
    RAISE EXCEPTION 'Already %', v_row.status;
  END IF;

  IF p_action = 'approve' THEN
    IF v_row.status <> 'pending' THEN RAISE EXCEPTION 'Must be pending to approve'; END IF;
    UPDATE public.payout_requests
       SET status = 'processing', reviewed_by = auth.uid(),
           review_note = COALESCE(p_reason, review_note)
     WHERE id = p_id;

  ELSIF p_action = 'complete' THEN
    IF v_row.status NOT IN ('pending','processing') THEN
      RAISE EXCEPTION 'Cannot complete from %', v_row.status;
    END IF;
    UPDATE public.payout_requests
       SET status = 'completed', reviewed_by = auth.uid(),
           processed_at = now(),
           tx_reference = COALESCE(p_tx_reference, tx_reference),
           review_note = COALESCE(p_reason, review_note)
     WHERE id = p_id;

  ELSE -- reject
    PERFORM public.update_casino_balance(
      v_row.user_id, v_row.amount_usd, 'withdrawal_refund', v_row.id,
      format('Rejected %s payout: %s', v_row.method, COALESCE(p_reason,'admin reject'))
    );
    UPDATE public.payout_requests
       SET status = 'rejected', reviewed_by = auth.uid(),
           processed_at = now(),
           review_note = COALESCE(p_reason, 'admin reject')
     WHERE id = p_id;
  END IF;

  INSERT INTO public.audit_logs(user_id, event_type, event_details, amount, source)
  VALUES (auth.uid(), 'admin_payout_' || p_action,
    jsonb_build_object('id', p_id, 'tx_ref', p_tx_reference, 'reason', p_reason),
    v_row.amount_usd, 'rpc');

  RETURN jsonb_build_object('ok', true, 'status',
    CASE p_action WHEN 'approve' THEN 'processing'
                  WHEN 'complete' THEN 'completed'
                  ELSE 'rejected' END);
END;
$$;

-- ============================================================
-- User-facing summary
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_user_withdrawal_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_today numeric;
  v_balance numeric;
  v_recent jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT
    COALESCE((SELECT SUM(amount_usd) FROM public.payout_requests
      WHERE user_id = v_user AND status <> 'rejected' AND status <> 'cancelled'
        AND created_at > now() - interval '24 hours'), 0)
    +
    COALESCE((SELECT SUM(amount) FROM public.crypto_withdrawals
      WHERE user_id = v_user AND status <> 'rejected'
        AND created_at > now() - interval '24 hours'), 0)
  INTO v_today;

  SELECT balance INTO v_balance FROM public.casino_wallets
   WHERE user_id = v_user AND currency = 'USDT';

  SELECT jsonb_agg(row_to_json(r) ORDER BY created_at DESC)
  INTO v_recent
  FROM (
    SELECT id, 'crypto'::text AS method, chain AS detail,
           amount AS amount_usd, fee, net_amount AS net_usd,
           status, tx_hash AS tx_reference, created_at
    FROM public.crypto_withdrawals WHERE user_id = v_user
    UNION ALL
    SELECT id, method, COALESCE(destination->>'email',
                                destination->>'upi_id',
                                destination->>'account_number') AS detail,
           amount_usd, fee_usd AS fee, net_usd,
           status, tx_reference, created_at
    FROM public.payout_requests WHERE user_id = v_user
    ORDER BY created_at DESC
    LIMIT 20
  ) r;

  RETURN jsonb_build_object(
    'balance', COALESCE(v_balance, 0),
    'daily_used', v_today,
    'daily_cap', 5000,
    'remaining', GREATEST(0, 5000 - v_today),
    'recent', COALESCE(v_recent, '[]'::jsonb)
  );
END;
$$;