CREATE OR REPLACE FUNCTION public.tg_ledger_chain_compute()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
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
  NEW.row_hash := encode(extensions.digest(v_payload, 'sha256'), 'hex');
  UPDATE public.ledger_chain_heads SET last_hash = NEW.row_hash, last_seq = NEW.chain_seq, updated_at = now()
   WHERE user_id = NEW.user_id;
  RETURN NEW;
END; $function$;