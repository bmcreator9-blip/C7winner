
-- Public RPC: returns the platform's hot-wallet deposit addresses for users.
CREATE OR REPLACE FUNCTION public.get_platform_deposit_addresses()
RETURNS TABLE(chain text, address text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT pw.chain, pw.wallet_address
  FROM public.platform_wallets pw
  WHERE pw.wallet_type = 'hot'
    AND pw.wallet_address IS NOT NULL
    AND length(pw.wallet_address) > 0;
$$;

REVOKE ALL ON FUNCTION public.get_platform_deposit_addresses() FROM public;
GRANT EXECUTE ON FUNCTION public.get_platform_deposit_addresses() TO authenticated, anon;

-- Admin RPC: force a stuck "processing" withdrawal to completed (or failed),
-- with optional tx_hash override. Used by the queue's "Force complete" button.
CREATE OR REPLACE FUNCTION public.admin_force_complete_withdrawal(
  p_withdrawal_id uuid,
  p_tx_hash text DEFAULT NULL,
  p_mark_failed boolean DEFAULT false,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_w public.crypto_withdrawals%ROWTYPE;
  v_tx text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT * INTO v_w FROM public.crypto_withdrawals WHERE id = p_withdrawal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Withdrawal not found'; END IF;
  IF v_w.status NOT IN ('processing','pending') THEN
    RAISE EXCEPTION 'Withdrawal is already %', v_w.status;
  END IF;

  IF p_mark_failed THEN
    -- Refund the user
    PERFORM public.update_casino_balance(
      v_w.user_id, v_w.amount, 'withdrawal_refund',
      v_w.id, format('Force-failed: %s', COALESCE(p_reason,'admin override'))
    );
    UPDATE public.crypto_withdrawals
       SET status = 'rejected',
           review_note = COALESCE(p_reason, 'Force-failed by admin'),
           reviewed_by = auth.uid(),
           processed_at = now()
     WHERE id = p_withdrawal_id;
  ELSE
    v_tx := COALESCE(p_tx_hash, 'manual_' || substr(replace(gen_random_uuid()::text,'-',''),1,16));
    UPDATE public.crypto_withdrawals
       SET status = 'completed',
           tx_hash = v_tx,
           reviewed_by = auth.uid(),
           processed_at = COALESCE(processed_at, now())
     WHERE id = p_withdrawal_id;
  END IF;

  INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
  VALUES (auth.uid(), 'admin_withdrawal_force_completed',
    jsonb_build_object('withdrawal_id', p_withdrawal_id,
                       'mark_failed', p_mark_failed,
                       'tx_hash', v_tx,
                       'reason', p_reason),
    v_w.amount, 'rpc');

  RETURN jsonb_build_object('success', true, 'tx_hash', v_tx, 'status',
    CASE WHEN p_mark_failed THEN 'rejected' ELSE 'completed' END);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_force_complete_withdrawal(uuid, text, boolean, text) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_force_complete_withdrawal(uuid, text, boolean, text) TO authenticated;
