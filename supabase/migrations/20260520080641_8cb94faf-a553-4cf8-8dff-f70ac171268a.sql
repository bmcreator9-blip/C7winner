
CREATE TABLE IF NOT EXISTS public.payment_gateway_keys (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

ALTER TABLE public.payment_gateway_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage payment keys" ON public.payment_gateway_keys;
CREATE POLICY "Admins manage payment keys"
  ON public.payment_gateway_keys
  FOR ALL
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Seed empty rows so the admin UI shows the inputs immediately
INSERT INTO public.payment_gateway_keys(key, value) VALUES
  ('razorpay_key_id', ''),
  ('razorpay_key_secret', ''),
  ('razorpay_webhook_secret', '')
ON CONFLICT (key) DO NOTHING;
