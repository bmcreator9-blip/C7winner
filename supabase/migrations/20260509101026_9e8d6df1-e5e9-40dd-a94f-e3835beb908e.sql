
-- 1. Expand audit_logs
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS status text,
  ADD COLUMN IF NOT EXISTS amount numeric;

-- 2. Audit logs append-only: revoke UPDATE/DELETE from every role
REVOKE UPDATE, DELETE ON public.audit_logs FROM PUBLIC, anon, authenticated;

-- Drop the over-broad ALL policy and replace with SELECT-only for admins (insert is via SECURITY DEFINER RPC)
DROP POLICY IF EXISTS "Admins have full audit log access" ON public.audit_logs;
CREATE POLICY "Admins read audit logs"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role));

-- 3. Lock log_audit_event to authenticated + service_role only
REVOKE EXECUTE ON FUNCTION public.log_audit_event(uuid, text, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_audit_event(uuid, text, jsonb, text, text) TO authenticated;

-- 4. Idempotency: prevent double-credit/debit per (user, type, reference)
CREATE UNIQUE INDEX IF NOT EXISTS casino_transactions_idempotency_idx
  ON public.casino_transactions (user_id, type, reference_id)
  WHERE reference_id IS NOT NULL;

-- 5. Hard CHECK on casino_wallets.balance >= 0 (defense-in-depth alongside trigger)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'casino_wallets_balance_nonneg'
  ) THEN
    ALTER TABLE public.casino_wallets
      ADD CONSTRAINT casino_wallets_balance_nonneg CHECK (balance >= 0);
  END IF;
END $$;

-- 6. Withdraw rate limiting helper (3/hour per user, used by casino-withdraw)
CREATE OR REPLACE FUNCTION public.check_withdraw_rate_limit(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_count int;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM public.crypto_withdrawals
  WHERE user_id = p_user_id
    AND created_at > now() - interval '1 hour';
  RETURN v_count < 3;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.check_withdraw_rate_limit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_withdraw_rate_limit(uuid) TO authenticated;
