-- 1. Grant service_role + authenticated execute on rpc_process_deposit
GRANT EXECUTE ON FUNCTION public.rpc_process_deposit(uuid, numeric, text, text, text) TO service_role, authenticated;

-- 2. Ledger immutability — DB-physics enforcement
CREATE OR REPLACE FUNCTION public.tg_block_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'casino_transactions is append-only (% blocked)', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$;

DROP TRIGGER IF EXISTS casino_transactions_no_update ON public.casino_transactions;
DROP TRIGGER IF EXISTS casino_transactions_no_delete ON public.casino_transactions;

CREATE TRIGGER casino_transactions_no_update
  BEFORE UPDATE ON public.casino_transactions
  FOR EACH ROW EXECUTE FUNCTION public.tg_block_ledger_mutation();

CREATE TRIGGER casino_transactions_no_delete
  BEFORE DELETE ON public.casino_transactions
  FOR EACH ROW EXECUTE FUNCTION public.tg_block_ledger_mutation();