-- 1. crash_rounds: RESTRICTIVE deny on non-completed rounds (defense-in-depth)
DROP POLICY IF EXISTS "Deny SELECT on active crash rounds" ON public.crash_rounds;
CREATE POLICY "Deny SELECT on active crash rounds"
ON public.crash_rounds AS RESTRICTIVE
FOR SELECT TO authenticated
USING (status = 'completed');

-- 2. Atomic CCAvenue claim+credit RPC (eliminates TOCTOU double-credit)
CREATE OR REPLACE FUNCTION public.ccavenue_claim_credit(
  p_order_id text,
  p_tracking_id text DEFAULT NULL,
  p_response jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.ccavenue_orders%ROWTYPE;
  v_usdt numeric;
  v_rate numeric;
BEGIN
  UPDATE public.ccavenue_orders
     SET status = 'success',
         tracking_id = COALESCE(p_tracking_id, tracking_id),
         response_data = COALESCE(p_response, response_data),
         processed_at = now()
   WHERE order_id = p_order_id
     AND status <> 'success'
   RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('credited', false, 'reason', 'already_processed_or_missing');
  END IF;

  SELECT inr_usdt_rate INTO v_rate FROM public.admin_casino_config WHERE id = 'default';
  IF v_rate IS NULL OR v_rate < 70 OR v_rate > 110 THEN v_rate := 86; END IF;

  v_usdt := CASE WHEN v_row.currency = 'INR'
                 THEN round((v_row.amount / v_rate)::numeric, 2)
                 ELSE v_row.amount END;

  PERFORM public.update_casino_balance(
    v_row.user_id, v_usdt, 'deposit', v_row.id,
    format('CCAvenue %s %s (order %s, track %s)', v_row.currency, v_row.amount, p_order_id, COALESCE(p_tracking_id,'-'))
  );

  RETURN jsonb_build_object(
    'credited', true,
    'user_id', v_row.user_id,
    'usdt_amount', v_usdt,
    'currency', v_row.currency,
    'amount', v_row.amount
  );
END;
$$;

-- 3. Drop sensitive financial tables from realtime publication
ALTER PUBLICATION supabase_realtime DROP TABLE public.transactions;
ALTER PUBLICATION supabase_realtime DROP TABLE public.wallet_transactions;
ALTER PUBLICATION supabase_realtime DROP TABLE public.deposit_monitors;
ALTER PUBLICATION supabase_realtime DROP TABLE public.wallets;