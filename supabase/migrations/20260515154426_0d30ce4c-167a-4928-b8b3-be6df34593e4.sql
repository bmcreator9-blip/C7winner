-- Idempotency tracking for PayPal deposits
CREATE TABLE IF NOT EXISTS public.paypal_payment_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  amount_usd numeric NOT NULL CHECK (amount_usd > 0),
  paypal_order_id text UNIQUE,
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created','captured','failed','cancelled')),
  captured_amount numeric,
  credited boolean NOT NULL DEFAULT false,
  capture_id text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_paypal_intents_user_status_created
  ON public.paypal_payment_intents (user_id, status, created_at DESC);

ALTER TABLE public.paypal_payment_intents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own paypal intents" ON public.paypal_payment_intents;
CREATE POLICY "Users can view own paypal intents"
  ON public.paypal_payment_intents
  FOR SELECT
  USING (auth.uid() = user_id);

-- No direct insert/update/delete from clients — only SECURITY DEFINER funcs / service role.

DROP TRIGGER IF EXISTS trg_paypal_intents_updated_at ON public.paypal_payment_intents;
CREATE TRIGGER trg_paypal_intents_updated_at
  BEFORE UPDATE ON public.paypal_payment_intents
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Reuse a still-open recent intent for the same user/amount (last 90s)
CREATE OR REPLACE FUNCTION public.find_recent_paypal_intent(
  p_user_id uuid,
  p_amount numeric
)
RETURNS TABLE(id uuid, paypal_order_id text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.id, i.paypal_order_id
  FROM public.paypal_payment_intents i
  WHERE i.user_id = p_user_id
    AND i.status = 'created'
    AND i.amount_usd = p_amount
    AND i.paypal_order_id IS NOT NULL
    AND i.created_at > now() - interval '90 seconds'
  ORDER BY i.created_at DESC
  LIMIT 1;
$$;

-- Record an intent row after PayPal returns the order id (called from edge fn with service role)
CREATE OR REPLACE FUNCTION public.record_paypal_intent(
  p_user_id uuid,
  p_amount numeric,
  p_order_id text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.paypal_payment_intents (user_id, amount_usd, paypal_order_id, status)
  VALUES (p_user_id, p_amount, p_order_id, 'created')
  ON CONFLICT (paypal_order_id) DO UPDATE
    SET updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Atomic capture: locks intent row, credits wallet exactly once, idempotent on retries.
-- Returns: { already_credited boolean, credited numeric, balance numeric }
CREATE OR REPLACE FUNCTION public.record_paypal_capture(
  p_user_id uuid,
  p_order_id text,
  p_amount_usd numeric,
  p_capture_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_intent public.paypal_payment_intents%ROWTYPE;
  v_balance numeric;
  v_credit numeric;
BEGIN
  IF p_user_id IS NULL OR p_order_id IS NULL OR p_amount_usd IS NULL OR p_amount_usd <= 0 THEN
    RAISE EXCEPTION 'Invalid capture parameters';
  END IF;

  -- Lock or create the intent atomically.
  INSERT INTO public.paypal_payment_intents (user_id, amount_usd, paypal_order_id, status)
  VALUES (p_user_id, p_amount_usd, p_order_id, 'created')
  ON CONFLICT (paypal_order_id) DO NOTHING;

  SELECT * INTO v_intent
  FROM public.paypal_payment_intents
  WHERE paypal_order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Intent not found after upsert';
  END IF;

  IF v_intent.user_id <> p_user_id THEN
    RAISE EXCEPTION 'Order does not belong to user';
  END IF;

  -- Already credited? Short-circuit (idempotent).
  IF v_intent.credited = true THEN
    SELECT balance INTO v_balance FROM public.casino_wallets
      WHERE user_id = p_user_id AND currency = 'USDT';
    RETURN jsonb_build_object(
      'already_credited', true,
      'credited', v_intent.captured_amount,
      'balance', v_balance
    );
  END IF;

  v_credit := round(p_amount_usd::numeric, 2); -- USD->USDT 1:1

  -- Credit wallet (raises on insufficient — not possible for a deposit, but safe).
  v_balance := public.update_casino_balance(
    p_user_id,
    v_credit,
    'deposit',
    NULL,
    format('PayPal deposit %s', p_order_id)
  );

  UPDATE public.paypal_payment_intents
     SET status = 'captured',
         captured_amount = v_credit,
         capture_id = p_capture_id,
         credited = true,
         updated_at = now()
   WHERE id = v_intent.id;

  RETURN jsonb_build_object(
    'already_credited', false,
    'credited', v_credit,
    'balance', v_balance
  );
END;
$$;

-- Mark an intent failed (also idempotent)
CREATE OR REPLACE FUNCTION public.mark_paypal_intent_failed(
  p_order_id text,
  p_reason text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.paypal_payment_intents
     SET status = CASE WHEN credited THEN status ELSE 'failed' END,
         last_error = p_reason,
         updated_at = now()
   WHERE paypal_order_id = p_order_id;
$$;