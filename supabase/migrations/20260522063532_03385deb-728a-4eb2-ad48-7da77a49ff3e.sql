
DROP FUNCTION IF EXISTS public.rpc_reconcile_wallets();

-- engine column / observability tables may already exist; rest is idempotent
ALTER TABLE public.casino_transactions
  ADD COLUMN IF NOT EXISTS engine TEXT NOT NULL DEFAULT 'v1';
CREATE INDEX IF NOT EXISTS idx_casino_transactions_engine_created
  ON public.casino_transactions (engine, created_at DESC);

CREATE TABLE IF NOT EXISTS public.dual_path_log (
  id BIGSERIAL PRIMARY KEY,
  route TEXT NOT NULL,
  engine TEXT NOT NULL CHECK (engine IN ('v1','v2','shadow')),
  user_id UUID,
  status TEXT NOT NULL CHECK (status IN ('ok','error','rate_limited','idempotent_hit')),
  duration_ms INTEGER,
  request_id TEXT,
  payload_hash TEXT,
  error_code TEXT,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_dpl_route_created ON public.dual_path_log (route, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dpl_user_created  ON public.dual_path_log (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dpl_engine_status ON public.dual_path_log (engine, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.convergence_diffs (
  id BIGSERIAL PRIMARY KEY,
  rule_name TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('INFO','WARNING','CRITICAL')),
  user_id UUID,
  entity_ref TEXT,
  expected NUMERIC,
  actual NUMERIC,
  diff NUMERIC,
  details JSONB DEFAULT '{}'::jsonb,
  reconcile_run_id BIGINT,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_cd_rule_unresolved ON public.convergence_diffs (rule_name, detected_at DESC) WHERE resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_cd_severity_unresolved ON public.convergence_diffs (severity, detected_at DESC) WHERE resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_cd_user ON public.convergence_diffs (user_id) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.wallet_balance_snapshot_pre_v2 (
  user_id UUID PRIMARY KEY,
  balance NUMERIC NOT NULL,
  locked_balance NUMERIC NOT NULL DEFAULT 0,
  total_wagered NUMERIC NOT NULL DEFAULT 0,
  total_won NUMERIC NOT NULL DEFAULT 0,
  total_deposited NUMERIC NOT NULL DEFAULT 0,
  total_withdrawn NUMERIC NOT NULL DEFAULT 0,
  ledger_sum NUMERIC NOT NULL DEFAULT 0,
  snapshotted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reconcile_runs (
  id BIGSERIAL PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  duration_ms INTEGER,
  wallets_checked INTEGER DEFAULT 0,
  critical_count INTEGER DEFAULT 0,
  warning_count INTEGER DEFAULT 0,
  info_count INTEGER DEFAULT 0,
  error TEXT,
  summary JSONB DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_reconcile_runs_started ON public.reconcile_runs (started_at DESC);

ALTER TABLE public.dual_path_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.convergence_diffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_balance_snapshot_pre_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reconcile_runs ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN CREATE POLICY "admin read dual_path_log" ON public.dual_path_log FOR SELECT TO authenticated USING (has_role(auth.uid(),'admin'::app_role)); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE POLICY "deny client writes dual_path_log" ON public.dual_path_log AS RESTRICTIVE FOR ALL TO anon,authenticated USING (false) WITH CHECK (false); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE POLICY "admin read convergence_diffs" ON public.convergence_diffs FOR SELECT TO authenticated USING (has_role(auth.uid(),'admin'::app_role)); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE POLICY "deny client writes convergence_diffs" ON public.convergence_diffs AS RESTRICTIVE FOR ALL TO anon,authenticated USING (false) WITH CHECK (false); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE POLICY "admin read snapshot" ON public.wallet_balance_snapshot_pre_v2 FOR SELECT TO authenticated USING (has_role(auth.uid(),'admin'::app_role)); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE POLICY "deny client writes snapshot" ON public.wallet_balance_snapshot_pre_v2 AS RESTRICTIVE FOR ALL TO anon,authenticated USING (false) WITH CHECK (false); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE POLICY "admin read reconcile_runs" ON public.reconcile_runs FOR SELECT TO authenticated USING (has_role(auth.uid(),'admin'::app_role)); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE POLICY "deny client writes reconcile_runs" ON public.reconcile_runs AS RESTRICTIVE FOR ALL TO anon,authenticated USING (false) WITH CHECK (false); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.rpc_log_dual_path(
  p_route TEXT, p_engine TEXT, p_user_id UUID, p_status TEXT,
  p_duration_ms INTEGER DEFAULT NULL, p_request_id TEXT DEFAULT NULL,
  p_error_code TEXT DEFAULT NULL, p_details JSONB DEFAULT '{}'::jsonb
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.dual_path_log(route,engine,user_id,status,duration_ms,request_id,error_code,details)
  VALUES (p_route,p_engine,p_user_id,p_status,p_duration_ms,p_request_id,p_error_code,COALESCE(p_details,'{}'::jsonb));
EXCEPTION WHEN OTHERS THEN NULL;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_log_dual_path(TEXT,TEXT,UUID,TEXT,INTEGER,TEXT,TEXT,JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_log_dual_path(TEXT,TEXT,UUID,TEXT,INTEGER,TEXT,TEXT,JSONB) TO service_role, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_snapshot_wallets_pre_v2()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count INTEGER;
BEGIN
  INSERT INTO public.wallet_balance_snapshot_pre_v2(user_id,balance,locked_balance,total_wagered,total_won,total_deposited,total_withdrawn,ledger_sum)
  SELECT w.user_id, COALESCE(w.balance,0), COALESCE(w.locked_balance,0),
         COALESCE(w.total_wagered,0), COALESCE(w.total_won,0),
         COALESCE(w.total_deposited,0), COALESCE(w.total_withdrawn,0),
         COALESCE((SELECT SUM(amount) FROM public.casino_transactions ct WHERE ct.user_id=w.user_id),0)
  FROM public.casino_wallets w
  ON CONFLICT (user_id) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_snapshot_wallets_pre_v2() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_snapshot_wallets_pre_v2() TO service_role;

CREATE OR REPLACE FUNCTION public.rpc_reconcile_wallets()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_run_id BIGINT;
  v_start TIMESTAMPTZ := clock_timestamp();
  v_wallets INTEGER := 0;
  v_critical INTEGER := 0;
  v_warning INTEGER := 0;
  v_info INTEGER := 0;
  v_added INTEGER;
  v_eps NUMERIC := 0.01;
BEGIN
  INSERT INTO public.reconcile_runs(started_at) VALUES (v_start) RETURNING id INTO v_run_id;

  -- R1
  WITH ledger AS (SELECT user_id, COALESCE(SUM(amount),0) AS s FROM public.casino_transactions GROUP BY user_id),
  diffs AS (
    SELECT w.user_id, COALESCE(w.balance,0)+COALESCE(w.locked_balance,0) AS expected, COALESCE(l.s,0) AS actual
    FROM public.casino_wallets w LEFT JOIN ledger l ON l.user_id=w.user_id
  ),
  ins AS (
    INSERT INTO public.convergence_diffs(rule_name,severity,user_id,expected,actual,diff,details,reconcile_run_id)
    SELECT 'R1_wallet_vs_ledger','CRITICAL',user_id,expected,actual,expected-actual,
           jsonb_build_object('note','wallet.balance+locked != sum(ledger.amount)'),v_run_id
    FROM diffs WHERE ABS(expected-actual) > v_eps
    RETURNING 1
  ) SELECT COUNT(*) INTO v_added FROM ins;
  v_critical := v_critical + v_added;

  SELECT COUNT(*) INTO v_wallets FROM public.casino_wallets;

  -- R3
  WITH missing AS (
    SELECT cw.id, cw.user_id, cw.net_amount FROM public.crypto_withdrawals cw
    WHERE cw.status='completed' AND NOT EXISTS (
      SELECT 1 FROM public.casino_transactions ct WHERE ct.reference_id=cw.id AND ct.type='withdrawal'
    )
  ), ins AS (
    INSERT INTO public.convergence_diffs(rule_name,severity,user_id,entity_ref,expected,actual,diff,details,reconcile_run_id)
    SELECT 'R3_withdrawal_missing_ledger','CRITICAL',user_id,id::text,net_amount,0,net_amount,
           jsonb_build_object('note','completed withdrawal lacks ledger entry'),v_run_id
    FROM missing RETURNING 1
  ) SELECT COUNT(*) INTO v_added FROM ins;
  v_critical := v_critical + v_added;

  -- R4
  WITH dups AS (
    SELECT reference_id,type,COUNT(*) AS c,SUM(amount) AS total
    FROM public.casino_transactions WHERE reference_id IS NOT NULL
    GROUP BY reference_id,type HAVING COUNT(*)>1
  ), ins AS (
    INSERT INTO public.convergence_diffs(rule_name,severity,entity_ref,expected,actual,diff,details,reconcile_run_id)
    SELECT 'R4_duplicate_reference','CRITICAL',reference_id::text||'|'||type,1,c,c-1,
           jsonb_build_object('total_amount',total,'type',type),v_run_id
    FROM dups RETURNING 1
  ) SELECT COUNT(*) INTO v_added FROM ins;
  v_critical := v_critical + v_added;

  -- R7
  WITH negs AS (SELECT user_id,balance,locked_balance FROM public.casino_wallets WHERE balance<0 OR locked_balance<0),
  ins AS (
    INSERT INTO public.convergence_diffs(rule_name,severity,user_id,expected,actual,diff,details,reconcile_run_id)
    SELECT 'R7_negative_balance','CRITICAL',user_id,0,balance,balance,
           jsonb_build_object('locked_balance',locked_balance),v_run_id
    FROM negs RETURNING 1
  ) SELECT COUNT(*) INTO v_added FROM ins;
  v_critical := v_critical + v_added;

  -- R5 INFO
  WITH stats AS (SELECT engine,COUNT(*) AS c FROM public.casino_transactions WHERE created_at>now()-interval '1 hour' GROUP BY engine),
  ins AS (
    INSERT INTO public.convergence_diffs(rule_name,severity,entity_ref,expected,actual,diff,details,reconcile_run_id)
    SELECT 'R5_engine_volume_1h','INFO',engine,NULL,c,NULL,jsonb_build_object('window','1h'),v_run_id
    FROM stats RETURNING 1
  ) SELECT COUNT(*) INTO v_added FROM ins;
  v_info := v_info + v_added;

  -- R6 WARNING
  WITH v2 AS (
    SELECT COUNT(*) FILTER (WHERE status='ok') AS ok_c, COUNT(*) FILTER (WHERE status='error') AS err_c, COUNT(*) AS total_c
    FROM public.dual_path_log WHERE engine='v2' AND created_at>now()-interval '1 hour'
  ), ins AS (
    INSERT INTO public.convergence_diffs(rule_name,severity,entity_ref,expected,actual,diff,details,reconcile_run_id)
    SELECT 'R6_v2_error_rate_1h','WARNING','v2',0.01,err_c::numeric/total_c,(err_c::numeric/total_c)-0.01,
           jsonb_build_object('ok',ok_c,'err',err_c,'total',total_c),v_run_id
    FROM v2 WHERE total_c>0 AND (err_c::numeric/total_c)>0.01
    RETURNING 1
  ) SELECT COUNT(*) INTO v_added FROM ins;
  v_warning := v_warning + v_added;

  UPDATE public.reconcile_runs
  SET finished_at=clock_timestamp(),
      duration_ms=EXTRACT(MILLISECONDS FROM (clock_timestamp()-v_start))::int,
      wallets_checked=v_wallets, critical_count=v_critical,
      warning_count=v_warning, info_count=v_info,
      summary=jsonb_build_object('eps',v_eps)
  WHERE id=v_run_id;

  RETURN jsonb_build_object('run_id',v_run_id,'wallets',v_wallets,'critical',v_critical,'warning',v_warning,'info',v_info);
EXCEPTION WHEN OTHERS THEN
  UPDATE public.reconcile_runs SET finished_at=clock_timestamp(), error=SQLERRM WHERE id=v_run_id;
  RAISE;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_reconcile_wallets() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_reconcile_wallets() TO service_role;
