
ALTER TABLE public.casino_transactions
  ADD COLUMN IF NOT EXISTS chain_seq bigint,
  ADD COLUMN IF NOT EXISTS prev_hash text,
  ADD COLUMN IF NOT EXISTS row_hash text;

CREATE INDEX IF NOT EXISTS idx_casino_tx_user_chain_seq
  ON public.casino_transactions(user_id, chain_seq);

CREATE TABLE IF NOT EXISTS public.ledger_chain_heads (
  user_id uuid PRIMARY KEY,
  last_seq bigint NOT NULL DEFAULT 0,
  last_hash text NOT NULL DEFAULT '0000000000000000000000000000000000000000000000000000000000000000',
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ledger_chain_heads ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='ledger_chain_heads' AND policyname='admin read chain heads') THEN
    CREATE POLICY "admin read chain heads" ON public.ledger_chain_heads FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='ledger_chain_heads' AND policyname='deny client writes chain heads') THEN
    CREATE POLICY "deny client writes chain heads" ON public.ledger_chain_heads AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;
END $$;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION public.tg_ledger_chain_compute()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_prev_hash text; v_prev_seq bigint; v_payload text;
BEGIN
  IF current_setting('app.ledger_engine', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'casino_transactions inserts must go through apply_ledger_entry';
  END IF;
  INSERT INTO public.ledger_chain_heads(user_id) VALUES (NEW.user_id) ON CONFLICT (user_id) DO NOTHING;
  SELECT last_hash, last_seq INTO v_prev_hash, v_prev_seq
    FROM public.ledger_chain_heads WHERE user_id = NEW.user_id FOR UPDATE;
  NEW.prev_hash := v_prev_hash;
  NEW.chain_seq := v_prev_seq + 1;
  v_payload := coalesce(v_prev_hash,'') || '|' || NEW.user_id::text || '|' || NEW.type || '|' ||
               NEW.amount::text || '|' || coalesce(NEW.balance_after::text,'') || '|' ||
               coalesce(NEW.idempotency_key,'') || '|' || coalesce(NEW.engine,'') || '|' || NEW.chain_seq::text;
  NEW.row_hash := encode(digest(v_payload, 'sha256'), 'hex');
  UPDATE public.ledger_chain_heads SET last_hash = NEW.row_hash, last_seq = NEW.chain_seq, updated_at = now()
   WHERE user_id = NEW.user_id;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS tg_ledger_chain_compute ON public.casino_transactions;
CREATE TRIGGER tg_ledger_chain_compute BEFORE INSERT ON public.casino_transactions
  FOR EACH ROW EXECUTE FUNCTION public.tg_ledger_chain_compute();

CREATE OR REPLACE FUNCTION public.rpc_verify_ledger_chain(p_user_id uuid, p_from_seq bigint DEFAULT 0)
RETURNS TABLE (total_checked bigint, divergence_seq bigint, expected_hash text, stored_hash text, head_hash text, head_seq bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_row record; v_prev text := ''; v_recomputed text; v_payload text; v_count bigint := 0;
        v_div_seq bigint := NULL; v_exp text := NULL; v_stored text := NULL;
        v_head_hash text; v_head_seq bigint;
BEGIN
  IF NOT has_role(auth.uid(), 'admin'::app_role) THEN RAISE EXCEPTION 'admin only'; END IF;
  IF p_from_seq > 0 THEN
    SELECT row_hash INTO v_prev FROM public.casino_transactions
      WHERE user_id = p_user_id AND chain_seq = p_from_seq - 1;
    v_prev := coalesce(v_prev,'');
  END IF;
  FOR v_row IN SELECT * FROM public.casino_transactions
    WHERE user_id = p_user_id AND chain_seq >= p_from_seq ORDER BY chain_seq ASC LOOP
    v_count := v_count + 1;
    v_payload := v_prev || '|' || v_row.user_id::text || '|' || v_row.type || '|' || v_row.amount::text || '|' ||
                 coalesce(v_row.balance_after::text,'') || '|' || coalesce(v_row.idempotency_key,'') || '|' ||
                 coalesce(v_row.engine,'') || '|' || v_row.chain_seq::text;
    v_recomputed := encode(digest(v_payload, 'sha256'), 'hex');
    IF v_recomputed IS DISTINCT FROM v_row.row_hash AND v_div_seq IS NULL THEN
      v_div_seq := v_row.chain_seq; v_exp := v_recomputed; v_stored := v_row.row_hash; EXIT;
    END IF;
    v_prev := v_row.row_hash;
  END LOOP;
  SELECT last_hash, last_seq INTO v_head_hash, v_head_seq FROM public.ledger_chain_heads WHERE user_id = p_user_id;
  total_checked := v_count; divergence_seq := v_div_seq; expected_hash := v_exp; stored_hash := v_stored;
  head_hash := v_head_hash; head_seq := v_head_seq;
  RETURN NEXT;
END; $$;

REVOKE ALL ON FUNCTION public.rpc_verify_ledger_chain(uuid, bigint) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_verify_ledger_chain(uuid, bigint) TO authenticated;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_casino_tx_user_idem
  ON public.casino_transactions(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Historical backfill (disable no-update guard during backfill only)
DO $$
DECLARE v_row record; v_prev text; v_seq bigint; v_payload text; v_hash text; v_user uuid := NULL;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.casino_transactions WHERE row_hash IS NULL LIMIT 1) THEN RETURN; END IF;
  ALTER TABLE public.casino_transactions DISABLE TRIGGER casino_transactions_no_update;
  FOR v_row IN
    SELECT id, user_id, type, amount, balance_after, idempotency_key, engine, created_at
      FROM public.casino_transactions ORDER BY user_id, created_at, id
  LOOP
    IF v_user IS DISTINCT FROM v_row.user_id THEN
      v_user := v_row.user_id; v_prev := ''; v_seq := 0;
    END IF;
    v_seq := v_seq + 1;
    v_payload := v_prev || '|' || v_row.user_id::text || '|' || v_row.type || '|' || v_row.amount::text || '|' ||
                 coalesce(v_row.balance_after::text,'') || '|' || coalesce(v_row.idempotency_key,'') || '|' ||
                 coalesce(v_row.engine,'') || '|' || v_seq::text;
    v_hash := encode(digest(v_payload, 'sha256'), 'hex');
    UPDATE public.casino_transactions SET prev_hash = v_prev, chain_seq = v_seq, row_hash = v_hash WHERE id = v_row.id;
    v_prev := v_hash;
    INSERT INTO public.ledger_chain_heads(user_id, last_seq, last_hash, updated_at)
    VALUES (v_user, v_seq, v_hash, now())
    ON CONFLICT (user_id) DO UPDATE SET last_seq = EXCLUDED.last_seq, last_hash = EXCLUDED.last_hash, updated_at = now();
  END LOOP;
  ALTER TABLE public.casino_transactions ENABLE TRIGGER casino_transactions_no_update;
END $$;
