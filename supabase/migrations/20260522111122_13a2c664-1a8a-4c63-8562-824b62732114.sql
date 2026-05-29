
-- F2: snapshots + Merkle attestations

CREATE TABLE IF NOT EXISTS public.wallet_balance_snapshot_daily (
  snapshot_date date NOT NULL,
  user_id uuid NOT NULL,
  balance numeric NOT NULL,
  locked_balance numeric NOT NULL DEFAULT 0,
  total_wagered numeric NOT NULL DEFAULT 0,
  total_won numeric NOT NULL DEFAULT 0,
  total_deposited numeric NOT NULL DEFAULT 0,
  total_withdrawn numeric NOT NULL DEFAULT 0,
  chain_head_seq bigint NOT NULL DEFAULT 0,
  chain_head_hash text NOT NULL DEFAULT '',
  ledger_sum numeric NOT NULL DEFAULT 0,
  drift numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (snapshot_date, user_id)
);
CREATE INDEX IF NOT EXISTS idx_wbsd_user ON public.wallet_balance_snapshot_daily(user_id, snapshot_date DESC);

ALTER TABLE public.wallet_balance_snapshot_daily ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='wallet_balance_snapshot_daily' AND policyname='admin read snapshots') THEN
    CREATE POLICY "admin read snapshots" ON public.wallet_balance_snapshot_daily FOR SELECT TO authenticated USING (has_role(auth.uid(),'admin'::app_role));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='wallet_balance_snapshot_daily' AND policyname='deny client writes snapshots') THEN
    CREATE POLICY "deny client writes snapshots" ON public.wallet_balance_snapshot_daily AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.ledger_attestations (
  attestation_date date PRIMARY KEY,
  merkle_root text NOT NULL,
  user_count integer NOT NULL,
  total_balance numeric NOT NULL,
  total_wagered numeric NOT NULL,
  total_won numeric NOT NULL,
  signed_at timestamptz,
  signature text,
  signer_kid text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ledger_attestations ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='ledger_attestations' AND policyname='admin read attestations') THEN
    CREATE POLICY "admin read attestations" ON public.ledger_attestations FOR SELECT TO authenticated USING (has_role(auth.uid(),'admin'::app_role));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='ledger_attestations' AND policyname='deny client writes attestations') THEN
    CREATE POLICY "deny client writes attestations" ON public.ledger_attestations AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;
END $$;

-- Snapshot one user for a given date (defaults to today UTC)
CREATE OR REPLACE FUNCTION public.rpc_snapshot_user_daily(p_user_id uuid, p_date date DEFAULT (now() AT TIME ZONE 'UTC')::date)
RETURNS public.wallet_balance_snapshot_daily
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_wallet record;
  v_head record;
  v_ledger_sum numeric;
  v_row public.wallet_balance_snapshot_daily;
BEGIN
  IF NOT (has_role(auth.uid(),'admin'::app_role) OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'admin or service_role only';
  END IF;

  SELECT * INTO v_wallet FROM public.casino_wallets WHERE user_id = p_user_id;
  IF v_wallet IS NULL THEN RAISE EXCEPTION 'wallet not found for %', p_user_id; END IF;

  SELECT last_seq AS chain_head_seq, last_hash AS chain_head_hash
    INTO v_head FROM public.ledger_chain_heads WHERE user_id = p_user_id;

  SELECT COALESCE(SUM(CASE WHEN type IN ('deposit','win','bonus','refund','adjustment_credit') THEN amount
                           WHEN type IN ('bet','withdrawal','adjustment_debit') THEN -amount
                           ELSE 0 END), 0)
    INTO v_ledger_sum
    FROM public.casino_transactions WHERE user_id = p_user_id;

  INSERT INTO public.wallet_balance_snapshot_daily AS s
    (snapshot_date, user_id, balance, locked_balance, total_wagered, total_won, total_deposited, total_withdrawn,
     chain_head_seq, chain_head_hash, ledger_sum, drift)
  VALUES (p_date, p_user_id, v_wallet.balance, v_wallet.locked_balance, v_wallet.total_wagered, v_wallet.total_won,
          v_wallet.total_deposited, v_wallet.total_withdrawn,
          COALESCE(v_head.chain_head_seq,0), COALESCE(v_head.chain_head_hash,''),
          v_ledger_sum, v_wallet.balance - v_ledger_sum)
  ON CONFLICT (snapshot_date, user_id) DO UPDATE
    SET balance = EXCLUDED.balance, locked_balance = EXCLUDED.locked_balance,
        total_wagered = EXCLUDED.total_wagered, total_won = EXCLUDED.total_won,
        total_deposited = EXCLUDED.total_deposited, total_withdrawn = EXCLUDED.total_withdrawn,
        chain_head_seq = EXCLUDED.chain_head_seq, chain_head_hash = EXCLUDED.chain_head_hash,
        ledger_sum = EXCLUDED.ledger_sum, drift = EXCLUDED.drift
  RETURNING * INTO v_row;
  RETURN v_row;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_snapshot_user_daily(uuid, date) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_snapshot_user_daily(uuid, date) TO authenticated, service_role;

-- Snapshot all wallets for a date (idempotent)
CREATE OR REPLACE FUNCTION public.rpc_snapshot_all_daily(p_date date DEFAULT (now() AT TIME ZONE 'UTC')::date)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid; v_count integer := 0;
BEGIN
  IF NOT (has_role(auth.uid(),'admin'::app_role) OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'admin or service_role only';
  END IF;
  FOR v_uid IN SELECT user_id FROM public.casino_wallets LOOP
    PERFORM public.rpc_snapshot_user_daily(v_uid, p_date);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_snapshot_all_daily(date) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_snapshot_all_daily(date) TO authenticated, service_role;

-- Build Merkle root over the day's snapshots (sorted by user_id for determinism)
CREATE OR REPLACE FUNCTION public.rpc_build_daily_attestation(p_date date DEFAULT ((now() AT TIME ZONE 'UTC')::date - 1))
RETURNS public.ledger_attestations
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_leaves text[];
  v_layer text[];
  v_next text[];
  v_i integer;
  v_root text;
  v_count integer := 0;
  v_total_balance numeric := 0;
  v_total_wagered numeric := 0;
  v_total_won numeric := 0;
  v_row record;
  v_att public.ledger_attestations;
BEGIN
  IF NOT (has_role(auth.uid(),'admin'::app_role) OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'admin or service_role only';
  END IF;

  v_leaves := ARRAY[]::text[];
  FOR v_row IN
    SELECT user_id, balance, chain_head_hash, total_wagered, total_won
      FROM public.wallet_balance_snapshot_daily
     WHERE snapshot_date = p_date
     ORDER BY user_id ASC
  LOOP
    v_leaves := v_leaves || encode(digest(
      v_row.user_id::text || '|' || v_row.balance::text || '|' || COALESCE(v_row.chain_head_hash,''),
      'sha256'), 'hex');
    v_count := v_count + 1;
    v_total_balance := v_total_balance + v_row.balance;
    v_total_wagered := v_total_wagered + v_row.total_wagered;
    v_total_won := v_total_won + v_row.total_won;
  END LOOP;

  IF v_count = 0 THEN
    v_root := encode(digest('empty:' || p_date::text, 'sha256'), 'hex');
  ELSE
    v_layer := v_leaves;
    WHILE array_length(v_layer, 1) > 1 LOOP
      v_next := ARRAY[]::text[];
      v_i := 1;
      WHILE v_i <= array_length(v_layer, 1) LOOP
        IF v_i + 1 <= array_length(v_layer, 1) THEN
          v_next := v_next || encode(digest(v_layer[v_i] || v_layer[v_i+1], 'sha256'), 'hex');
        ELSE
          -- odd node: duplicate
          v_next := v_next || encode(digest(v_layer[v_i] || v_layer[v_i], 'sha256'), 'hex');
        END IF;
        v_i := v_i + 2;
      END LOOP;
      v_layer := v_next;
    END LOOP;
    v_root := v_layer[1];
  END IF;

  INSERT INTO public.ledger_attestations AS a
    (attestation_date, merkle_root, user_count, total_balance, total_wagered, total_won)
  VALUES (p_date, v_root, v_count, v_total_balance, v_total_wagered, v_total_won)
  ON CONFLICT (attestation_date) DO UPDATE
    SET merkle_root = EXCLUDED.merkle_root, user_count = EXCLUDED.user_count,
        total_balance = EXCLUDED.total_balance, total_wagered = EXCLUDED.total_wagered,
        total_won = EXCLUDED.total_won, signed_at = NULL, signature = NULL
  RETURNING * INTO v_att;
  RETURN v_att;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_build_daily_attestation(date) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_build_daily_attestation(date) TO authenticated, service_role;

-- Finalize: store HMAC signature (service_role only)
CREATE OR REPLACE FUNCTION public.rpc_finalize_attestation(p_date date, p_signature text, p_kid text)
RETURNS public.ledger_attestations
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_att public.ledger_attestations;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'service_role only'; END IF;
  UPDATE public.ledger_attestations
     SET signature = p_signature, signer_kid = p_kid, signed_at = now()
   WHERE attestation_date = p_date
  RETURNING * INTO v_att;
  IF v_att IS NULL THEN RAISE EXCEPTION 'attestation not found for %', p_date; END IF;
  RETURN v_att;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_finalize_attestation(date, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_finalize_attestation(date, text, text) TO service_role;

-- Single-user fast reconcile (admin-only)
CREATE OR REPLACE FUNCTION public.rpc_reconcile_user(p_user_id uuid)
RETURNS TABLE (user_id uuid, projection_balance numeric, ledger_sum numeric, drift numeric, severity text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_bal numeric; v_sum numeric; v_drift numeric; v_sev text;
BEGIN
  IF NOT (has_role(auth.uid(),'admin'::app_role) OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'admin or service_role only';
  END IF;
  SELECT balance INTO v_bal FROM public.casino_wallets WHERE casino_wallets.user_id = p_user_id;
  SELECT COALESCE(SUM(CASE WHEN type IN ('deposit','win','bonus','refund','adjustment_credit') THEN amount
                           WHEN type IN ('bet','withdrawal','adjustment_debit') THEN -amount
                           ELSE 0 END), 0)
    INTO v_sum FROM public.casino_transactions WHERE casino_transactions.user_id = p_user_id;
  v_drift := COALESCE(v_bal,0) - v_sum;
  v_sev := CASE WHEN abs(v_drift) < 0.000001 THEN 'ok'
                WHEN abs(v_drift) < 0.01 THEN 'low'
                WHEN abs(v_drift) < 1 THEN 'warn'
                ELSE 'critical' END;
  IF v_sev <> 'ok' THEN
    INSERT INTO public.convergence_diffs(rule_name, severity, user_id, expected, actual, diff, entity_ref, details)
    VALUES ('user_reconcile', v_sev, p_user_id, v_sum, v_bal, v_drift, 'casino_wallets',
            jsonb_build_object('source','rpc_reconcile_user'));
  END IF;
  user_id := p_user_id; projection_balance := v_bal; ledger_sum := v_sum; drift := v_drift; severity := v_sev;
  RETURN NEXT;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_reconcile_user(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reconcile_user(uuid) TO authenticated, service_role;
