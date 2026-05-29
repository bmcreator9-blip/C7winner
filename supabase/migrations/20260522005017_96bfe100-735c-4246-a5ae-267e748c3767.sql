
-- Atomic nonce reservation to prevent duplicate provably-fair outcomes from concurrent bets
CREATE OR REPLACE FUNCTION public.reserve_fair_seed_nonce(p_user_id uuid)
RETURNS TABLE(
  seed_id uuid,
  server_seed text,
  server_seed_hash text,
  client_seed text,
  reserved_nonce integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.fair_seeds fs
     SET nonce = fs.nonce + 1
   WHERE fs.user_id = p_user_id
     AND fs.is_active = true
  RETURNING fs.id, fs.server_seed, fs.server_seed_hash, fs.client_seed, fs.nonce - 1;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_fair_seed_nonce(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_fair_seed_nonce(uuid) TO authenticated, service_role;

-- Atomic Razorpay credit gate: returns row only if it transitioned from credited=false to true
CREATE OR REPLACE FUNCTION public.razorpay_claim_credit(p_razorpay_order_id text)
RETURNS TABLE(id uuid, user_id uuid, amount_usdt numeric, amount_inr numeric)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.razorpay_orders ro
     SET credited = true,
         credited_at = now()
   WHERE ro.razorpay_order_id = p_razorpay_order_id
     AND ro.credited = false
  RETURNING ro.id, ro.user_id, ro.amount_usdt, ro.amount_inr;
END;
$$;

REVOKE ALL ON FUNCTION public.razorpay_claim_credit(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.razorpay_claim_credit(text) TO service_role;
