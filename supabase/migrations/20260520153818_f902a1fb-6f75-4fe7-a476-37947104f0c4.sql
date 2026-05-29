INSERT INTO public.payment_gateway_keys (key, value) VALUES
  ('razorpay_key_id', 'rzp_live_SrfZwnepdFtl4Q'),
  ('razorpay_key_secret', 'bz70caXRbwhxoqwdDGxPNBda')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();