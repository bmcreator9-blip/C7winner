CREATE TABLE IF NOT EXISTS public.paypal_unmatched_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  paypal_capture_id text UNIQUE NOT NULL,
  paypal_order_id text,
  payer_email text,
  amount_usd numeric NOT NULL CHECK (amount_usd > 0),
  raw_event jsonb NOT NULL,
  status text NOT NULL DEFAULT 'unmatched' CHECK (status IN ('unmatched','assigned','ignored')),
  assigned_user_id uuid,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_paypal_unmatched_status_created
  ON public.paypal_unmatched_payments (status, created_at DESC);

ALTER TABLE public.paypal_unmatched_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage unmatched paypal payments"
  ON public.paypal_unmatched_payments
  FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));

CREATE POLICY "Block client writes unmatched paypal payments"
  ON public.paypal_unmatched_payments
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));

CREATE TRIGGER trg_paypal_unmatched_updated_at
  BEFORE UPDATE ON public.paypal_unmatched_payments
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.resolve_unmatched_paypal_payment(
  p_unmatched_id uuid,
  p_target_user_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row public.paypal_unmatched_payments%ROWTYPE;
  v_credit jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT * INTO v_row FROM public.paypal_unmatched_payments
   WHERE id = p_unmatched_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unmatched payment not found'; END IF;
  IF v_row.status <> 'unmatched' THEN
    RAISE EXCEPTION 'Already %', v_row.status;
  END IF;

  v_credit := public.record_paypal_capture(
    p_target_user_id,
    COALESCE(v_row.paypal_order_id, 'unmatched_' || v_row.paypal_capture_id),
    v_row.amount_usd,
    v_row.paypal_capture_id
  );

  UPDATE public.paypal_unmatched_payments
     SET status = 'assigned',
         assigned_user_id = p_target_user_id,
         resolved_by = auth.uid(),
         resolved_at = now()
   WHERE id = p_unmatched_id;

  INSERT INTO public.audit_logs(user_id, event_type, event_details, amount, source)
  VALUES (auth.uid(), 'paypal_unmatched_resolved',
    jsonb_build_object('unmatched_id', p_unmatched_id,
                       'target_user', p_target_user_id,
                       'capture_id', v_row.paypal_capture_id),
    v_row.amount_usd, 'rpc');

  RETURN v_credit;
END;
$$;

CREATE OR REPLACE FUNCTION public.process_paypal_webhook_capture(
  p_capture_id text,
  p_order_id text,
  p_payer_email text,
  p_amount_usd numeric,
  p_raw jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid;
  v_credit jsonb;
BEGIN
  IF p_capture_id IS NULL OR p_amount_usd IS NULL OR p_amount_usd <= 0 THEN
    RAISE EXCEPTION 'Invalid webhook payload';
  END IF;

  IF EXISTS (SELECT 1 FROM public.paypal_payment_intents WHERE capture_id = p_capture_id AND credited)
     OR EXISTS (SELECT 1 FROM public.paypal_unmatched_payments WHERE paypal_capture_id = p_capture_id)
  THEN
    RETURN jsonb_build_object('status','duplicate');
  END IF;

  IF p_payer_email IS NOT NULL THEN
    SELECT id INTO v_user FROM public.profiles
     WHERE lower(email) = lower(p_payer_email)
     LIMIT 1;
  END IF;

  IF v_user IS NOT NULL THEN
    v_credit := public.record_paypal_capture(
      v_user,
      COALESCE(p_order_id, 'webhook_' || p_capture_id),
      p_amount_usd,
      p_capture_id
    );
    INSERT INTO public.audit_logs(user_id, event_type, event_details, amount, source)
    VALUES (v_user, 'paypal_webhook_credited',
      jsonb_build_object('capture_id', p_capture_id, 'order_id', p_order_id, 'payer_email', p_payer_email),
      p_amount_usd, 'webhook');
    RETURN jsonb_build_object('status','credited','credit',v_credit);
  END IF;

  INSERT INTO public.paypal_unmatched_payments
    (paypal_capture_id, paypal_order_id, payer_email, amount_usd, raw_event)
  VALUES (p_capture_id, p_order_id, p_payer_email, p_amount_usd, p_raw);

  INSERT INTO public.audit_logs(user_id, event_type, event_details, amount, source)
  VALUES (NULL, 'paypal_webhook_unmatched',
    jsonb_build_object('capture_id', p_capture_id, 'payer_email', p_payer_email),
    p_amount_usd, 'webhook');

  RETURN jsonb_build_object('status','unmatched');
END;
$$;