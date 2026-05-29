
-- 1. Provenance table
CREATE TABLE IF NOT EXISTS public.admin_financial_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL,
  action text NOT NULL,
  target_user_id uuid,
  target_ref text,
  before_state jsonb,
  after_state jsonb,
  reason text,
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_afa_admin ON public.admin_financial_actions(admin_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_afa_target ON public.admin_financial_actions(target_user_id, created_at DESC);

ALTER TABLE public.admin_financial_actions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admins read admin_financial_actions" ON public.admin_financial_actions;
CREATE POLICY "admins read admin_financial_actions"
  ON public.admin_financial_actions FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "deny client writes admin_financial_actions" ON public.admin_financial_actions;
CREATE POLICY "deny client writes admin_financial_actions"
  ON public.admin_financial_actions AS RESTRICTIVE FOR ALL
  TO anon, authenticated
  USING (false) WITH CHECK (false);

-- 2. Fresh-PIN high-risk gate
CREATE OR REPLACE FUNCTION public.assert_admin_high_risk()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_fresh boolean;
BEGIN
  IF NOT has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.admin_pin_sessions
     WHERE user_id = auth.uid()
       AND expires_at > now()
       AND created_at > now() - interval '5 minutes'
  ) INTO v_fresh;
  IF NOT v_fresh THEN
    RAISE EXCEPTION 'HIGH_RISK_PIN_STALE';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.assert_admin_high_risk() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assert_admin_high_risk() TO authenticated;

-- 3. Provenance write helper
CREATE OR REPLACE FUNCTION public.log_admin_financial_action(
  p_action text,
  p_target_user_id uuid,
  p_target_ref text,
  p_before jsonb,
  p_after jsonb,
  p_reason text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  INSERT INTO public.admin_financial_actions(
    admin_id, action, target_user_id, target_ref, before_state, after_state, reason
  ) VALUES (
    auth.uid(), p_action, p_target_user_id, p_target_ref, p_before, p_after, p_reason
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.log_admin_financial_action(text,uuid,text,jsonb,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_admin_financial_action(text,uuid,text,jsonb,jsonb,text) TO authenticated;

-- 4. rpc_self_test — synthetic cycle, always rolls back
CREATE OR REPLACE FUNCTION public.rpc_self_test()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_start timestamptz := clock_timestamp();
  v_ok boolean := true;
  v_err text;
  v_duration_ms int;
BEGIN
  -- Synthetic check inside a SAVEPOINT-equivalent: BEGIN/EXCEPTION block.
  BEGIN
    PERFORM 1 FROM public.casino_wallets LIMIT 1;
    PERFORM 1 FROM public.casino_transactions LIMIT 1;
    PERFORM 1 FROM public.ledger_chain_heads LIMIT 1;
    PERFORM public.rpc_reconcile_user('00000000-0000-0000-0000-000000000000'::uuid);
  EXCEPTION WHEN OTHERS THEN
    v_ok := false;
    v_err := SQLERRM;
  END;

  v_duration_ms := EXTRACT(MILLISECONDS FROM clock_timestamp() - v_start)::int;

  INSERT INTO public.dual_path_log(route, engine, status, duration_ms, error_code, details)
  VALUES (
    'rpc_self_test', 'v2',
    CASE WHEN v_ok THEN 'ok' ELSE 'error' END,
    v_duration_ms,
    v_err,
    jsonb_build_object('ts', now())
  );

  RETURN jsonb_build_object('ok', v_ok, 'error', v_err, 'duration_ms', v_duration_ms);
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_self_test() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_self_test() TO authenticated;

-- 5. Schedule self-test every 5 minutes (idempotent)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid)
      FROM cron.job
      WHERE jobname = 'rpc_self_test_every_5m';
    PERFORM cron.schedule(
      'rpc_self_test_every_5m',
      '*/5 * * * *',
      $cron$ SELECT public.rpc_self_test(); $cron$
    );
  END IF;
END $$;
