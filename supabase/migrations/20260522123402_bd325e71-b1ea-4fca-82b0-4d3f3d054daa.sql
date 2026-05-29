
-- ============================================================
-- F4.1 — Circuit Breakers, Anomaly Log, Thresholds, Quarantine
-- ============================================================

CREATE TABLE IF NOT EXISTS public.engine_circuit_breakers (
  scope         text PRIMARY KEY,
  state         text NOT NULL DEFAULT 'closed' CHECK (state IN ('closed','half_open','open')),
  reason        text,
  tripped_at    timestamptz,
  tripped_by    text,
  auto_reset_at timestamptz,
  metadata      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.engine_circuit_breakers (scope) VALUES
  ('global'),('withdrawals'),('deposits'),('bets'),('admin_credits')
ON CONFLICT DO NOTHING;

ALTER TABLE public.engine_circuit_breakers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admins read breakers" ON public.engine_circuit_breakers
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "admins write breakers" ON public.engine_circuit_breakers
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ----- Anomaly events
CREATE TABLE IF NOT EXISTS public.anomaly_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule         text NOT NULL,
  severity     text NOT NULL CHECK (severity IN ('info','warn','critical')),
  scope        text,
  evidence     jsonb NOT NULL DEFAULT '{}'::jsonb,
  action_taken text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_anomaly_events_recent ON public.anomaly_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_anomaly_events_rule ON public.anomaly_events (rule, created_at DESC);

ALTER TABLE public.anomaly_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins read anomaly_events" ON public.anomaly_events
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- ----- Containment thresholds (key/value)
CREATE TABLE IF NOT EXISTS public.containment_thresholds (
  key        text PRIMARY KEY,
  value      numeric NOT NULL,
  notes      text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

INSERT INTO public.containment_thresholds (key, value, notes) VALUES
  ('max_withdrawal_velocity_usd', 1000, 'Total approved+pending USDT over 10 min before bets-withdrawal breaker trips'),
  ('min_hot_wallet_usd', 25, 'Hot wallet floor; below this withdrawals breaker trips'),
  ('max_user_drift_usd', 5, 'Per-user wallet vs ledger drift before auto-quarantine'),
  ('max_safe_recompute_delta_usd', 50, 'Above this a safe recompute requires p_force=true'),
  ('idempotency_replay_surge', 20, '5-minute replay-hit count that trips bets breaker'),
  ('convergence_critical_streak', 3, 'CRITICAL convergence rows in 5 min that trip withdrawals+admin_credits'),
  ('self_test_failure_streak', 2, 'Consecutive self-test failures that trip bets')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.containment_thresholds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins read thresholds" ON public.containment_thresholds
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "admins write thresholds" ON public.containment_thresholds
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ----- Quarantine flag on wallets
ALTER TABLE public.casino_wallets
  ADD COLUMN IF NOT EXISTS quarantine boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS quarantine_reason text,
  ADD COLUMN IF NOT EXISTS quarantined_at timestamptz;

-- ----- Payout holds auto-release fields
ALTER TABLE public.payout_holds
  ADD COLUMN IF NOT EXISTS release_after timestamptz,
  ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_error text;

-- ============================================================
-- Breaker RPCs
-- ============================================================
CREATE OR REPLACE FUNCTION public.rpc_assert_breaker_closed(p_scope text)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_state text;
BEGIN
  -- bypass for system reconcile / recovery
  IF current_setting('app.containment_bypass', true) = 'on' THEN RETURN; END IF;

  SELECT state INTO v_state FROM public.engine_circuit_breakers
   WHERE scope IN (p_scope, 'global')
   ORDER BY CASE WHEN scope='global' THEN 0 ELSE 1 END
   LIMIT 1;

  IF v_state = 'open' THEN
    RAISE EXCEPTION 'E_BREAKER_OPEN: %', p_scope USING ERRCODE = 'P0001';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.rpc_trip_breaker(
  p_scope text, p_reason text, p_metadata jsonb DEFAULT '{}'::jsonb, p_auto_reset_minutes int DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_actor text := COALESCE(auth.uid()::text, 'system');
BEGIN
  INSERT INTO public.engine_circuit_breakers (scope, state, reason, tripped_at, tripped_by, auto_reset_at, metadata, updated_at)
  VALUES (p_scope, 'open', p_reason, now(), v_actor,
          CASE WHEN p_auto_reset_minutes IS NOT NULL THEN now() + (p_auto_reset_minutes||' minutes')::interval END,
          p_metadata, now())
  ON CONFLICT (scope) DO UPDATE SET
    state='open',
    reason=EXCLUDED.reason,
    tripped_at=now(),
    tripped_by=v_actor,
    auto_reset_at=EXCLUDED.auto_reset_at,
    metadata=EXCLUDED.metadata,
    updated_at=now();

  INSERT INTO public.audit_logs (event_type, source, event_details)
  VALUES ('breaker_tripped', p_scope, jsonb_build_object('reason', p_reason, 'metadata', p_metadata));
END $$;

CREATE OR REPLACE FUNCTION public.rpc_reset_breaker(p_scope text, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_admin_high_risk();
  UPDATE public.engine_circuit_breakers
     SET state='closed', reason=p_reason, auto_reset_at=NULL, updated_at=now()
   WHERE scope=p_scope;
  INSERT INTO public.audit_logs (event_type, source, event_details, user_id)
  VALUES ('breaker_reset', p_scope, jsonb_build_object('reason', p_reason), auth.uid());
END $$;

-- Auto-reset elapsed breakers (called by watchdog)
CREATE OR REPLACE FUNCTION public.rpc_auto_reset_due_breakers()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_n int;
BEGIN
  WITH upd AS (
    UPDATE public.engine_circuit_breakers
       SET state='closed', updated_at=now(), reason=COALESCE(reason,'')||' (auto-reset)'
     WHERE state='open' AND auto_reset_at IS NOT NULL AND auto_reset_at <= now()
     RETURNING 1
  ) SELECT count(*) INTO v_n FROM upd;
  RETURN COALESCE(v_n,0);
END $$;

-- ============================================================
-- Quarantine RPCs
-- ============================================================
CREATE OR REPLACE FUNCTION public.rpc_quarantine_wallet(p_user_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_before jsonb; v_after jsonb;
BEGIN
  SELECT to_jsonb(w) INTO v_before FROM public.casino_wallets w WHERE user_id=p_user_id;
  UPDATE public.casino_wallets
     SET quarantine=true, quarantine_reason=p_reason, quarantined_at=now()
   WHERE user_id=p_user_id;
  SELECT to_jsonb(w) INTO v_after FROM public.casino_wallets w WHERE user_id=p_user_id;

  INSERT INTO public.admin_financial_actions(admin_id, action, target_user_id, before_state, after_state, reason)
  VALUES (auth.uid(), 'wallet_quarantine', p_user_id, v_before, v_after, p_reason);
END $$;

CREATE OR REPLACE FUNCTION public.rpc_release_quarantine(p_user_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_before jsonb; v_after jsonb;
BEGIN
  PERFORM public.assert_admin_high_risk();
  SELECT to_jsonb(w) INTO v_before FROM public.casino_wallets w WHERE user_id=p_user_id;
  UPDATE public.casino_wallets
     SET quarantine=false, quarantine_reason=NULL, quarantined_at=NULL
   WHERE user_id=p_user_id;
  SELECT to_jsonb(w) INTO v_after FROM public.casino_wallets w WHERE user_id=p_user_id;

  INSERT INTO public.admin_financial_actions(admin_id, action, target_user_id, before_state, after_state, reason)
  VALUES (auth.uid(), 'wallet_release', p_user_id, v_before, v_after, p_reason);
END $$;

-- Bulk quarantine sweep based on critical convergence
CREATE OR REPLACE FUNCTION public.rpc_quarantine_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_n int := 0; r record;
BEGIN
  FOR r IN
    SELECT DISTINCT user_id
      FROM public.convergence_diffs
     WHERE severity='CRITICAL' AND user_id IS NOT NULL
       AND detected_at > now() - interval '15 minutes'
  LOOP
    UPDATE public.casino_wallets
       SET quarantine=true,
           quarantine_reason=COALESCE(quarantine_reason,'auto: critical convergence drift'),
           quarantined_at=COALESCE(quarantined_at, now())
     WHERE user_id=r.user_id AND quarantine=false;
    IF FOUND THEN v_n := v_n + 1; END IF;
  END LOOP;
  RETURN v_n;
END $$;

-- ============================================================
-- Patch apply_ledger_entry to honor quarantine
-- ============================================================
CREATE OR REPLACE FUNCTION public.apply_ledger_entry(
  p_user_id uuid, p_amount numeric, p_type text, p_reference_id uuid,
  p_idempotency_key text, p_description text DEFAULT NULL, p_game_type text DEFAULT NULL
) RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_existing numeric; v_before numeric; v_after numeric; v_quar boolean;
BEGIN
  PERFORM set_config('app.ledger_engine', 'on', true);

  IF p_idempotency_key IS NOT NULL THEN
    SELECT balance_after INTO v_existing FROM public.casino_transactions WHERE idempotency_key = p_idempotency_key;
    IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

  SELECT balance, quarantine INTO v_before, v_quar
    FROM public.casino_wallets WHERE user_id = p_user_id AND currency='USDT' FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.casino_wallets (user_id, balance, currency) VALUES (p_user_id, 0, 'USDT');
    v_before := 0; v_quar := false;
  END IF;

  IF v_quar AND COALESCE(current_setting('app.containment_bypass', true),'') <> 'on' THEN
    RAISE EXCEPTION 'E_WALLET_QUARANTINED' USING ERRCODE = 'P0001';
  END IF;

  v_after := v_before + p_amount;
  IF v_after < 0 THEN RAISE EXCEPTION 'INSUFFICIENT_BALANCE'; END IF;

  UPDATE public.casino_wallets SET
    balance = v_after,
    total_wagered   = CASE WHEN p_type='bet'      THEN total_wagered + ABS(p_amount) ELSE total_wagered END,
    total_won       = CASE WHEN p_type='win'      THEN total_won + p_amount          ELSE total_won END,
    total_deposited = CASE WHEN p_type='deposit'  THEN COALESCE(total_deposited,0) + p_amount ELSE total_deposited END,
    total_withdrawn = CASE WHEN p_type='withdrawal' THEN COALESCE(total_withdrawn,0) + ABS(p_amount) ELSE total_withdrawn END,
    updated_at = now()
  WHERE user_id = p_user_id AND currency='USDT';

  INSERT INTO public.casino_transactions
    (user_id, amount, type, reference_id, idempotency_key, balance_before, balance_after, description, game_type, currency, engine)
  VALUES (p_user_id, p_amount, p_type, p_reference_id, p_idempotency_key, v_before, v_after, p_description, p_game_type, 'USDT', 'v2');

  IF p_type = 'bet' THEN
    UPDATE public.bonus_claims
      SET wagered_so_far = wagered_so_far + ABS(p_amount),
          status = CASE WHEN wagered_so_far + ABS(p_amount) >= wagering_req THEN 'completed' ELSE status END,
          completed_at = CASE WHEN wagered_so_far + ABS(p_amount) >= wagering_req AND completed_at IS NULL THEN now() ELSE completed_at END
      WHERE user_id = p_user_id AND status = 'active';
  END IF;

  RETURN v_after;
END $$;

-- ============================================================
-- Safe recovery wrappers
-- ============================================================
CREATE OR REPLACE FUNCTION public.rpc_safe_recompute_wallet(
  p_user_id uuid, p_reason text, p_force boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_before numeric; v_after numeric; v_max numeric; v_delta numeric;
BEGIN
  PERFORM public.assert_admin_high_risk();
  SELECT value INTO v_max FROM public.containment_thresholds WHERE key='max_safe_recompute_delta_usd';
  v_max := COALESCE(v_max, 50);

  SELECT balance INTO v_before FROM public.casino_wallets WHERE user_id=p_user_id AND currency='USDT';
  PERFORM set_config('app.containment_bypass', 'on', true);
  PERFORM public.rpc_recompute_wallet_from_ledger(p_user_id);
  SELECT balance INTO v_after FROM public.casino_wallets WHERE user_id=p_user_id AND currency='USDT';

  v_delta := ABS(COALESCE(v_after,0) - COALESCE(v_before,0));
  IF v_delta > v_max AND NOT p_force THEN
    -- rollback by recomputing again (it's idempotent), but raise to signal
    RAISE EXCEPTION 'E_DELTA_TOO_LARGE: % > %', v_delta, v_max USING ERRCODE='P0001';
  END IF;

  INSERT INTO public.admin_financial_actions(admin_id, action, target_user_id, before_state, after_state, reason)
  VALUES (auth.uid(), 'safe_recompute_wallet', p_user_id,
          jsonb_build_object('balance', v_before),
          jsonb_build_object('balance', v_after, 'delta', v_delta, 'force', p_force),
          p_reason);

  RETURN jsonb_build_object('before', v_before, 'after', v_after, 'delta', v_delta);
END $$;

-- Replay attestation (read-only verify)
CREATE OR REPLACE FUNCTION public.rpc_replay_attestation(p_date date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_stored text; v_recomputed text; v_users int;
BEGIN
  SELECT merkle_root INTO v_stored FROM public.ledger_attestations WHERE attestation_date=p_date;
  IF v_stored IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_attestation_for_date');
  END IF;

  SELECT encode(digest(string_agg(user_id::text||':'||balance::text||':'||COALESCE(ledger_chain_head_hash,''), '|' ORDER BY user_id), 'sha256'), 'hex'),
         count(*)
    INTO v_recomputed, v_users
    FROM public.wallet_balance_snapshot_daily
   WHERE snapshot_date = p_date;

  RETURN jsonb_build_object('ok', v_stored = v_recomputed, 'stored', v_stored, 'recomputed', v_recomputed, 'users', v_users);
END $$;

-- ============================================================
-- Hold queue auto-release
-- ============================================================
CREATE OR REPLACE FUNCTION public.rpc_release_due_holds()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_released int := 0; v_skipped int := 0; v_failed int := 0; r record; v_open boolean;
BEGIN
  SELECT (state='open') INTO v_open FROM public.engine_circuit_breakers WHERE scope='withdrawals';
  IF v_open THEN RETURN jsonb_build_object('released',0,'skipped',0,'failed',0,'reason','withdrawals_breaker_open'); END IF;

  FOR r IN
    SELECT h.* FROM public.payout_holds h
     WHERE h.status='pending'
       AND h.release_after IS NOT NULL
       AND h.release_after <= now()
     LIMIT 200
  LOOP
    -- skip quarantined
    IF EXISTS (SELECT 1 FROM public.casino_wallets WHERE user_id=r.user_id AND quarantine=true) THEN
      v_skipped := v_skipped + 1; CONTINUE;
    END IF;
    BEGIN
      UPDATE public.payout_holds
         SET status='released', reviewed_at=now(), review_note='auto-released by F4 watchdog'
       WHERE id=r.id;
      v_released := v_released + 1;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.payout_holds SET attempts=attempts+1, last_error=SQLERRM WHERE id=r.id;
      v_failed := v_failed + 1;
    END;
  END LOOP;

  RETURN jsonb_build_object('released', v_released, 'skipped', v_skipped, 'failed', v_failed);
END $$;
