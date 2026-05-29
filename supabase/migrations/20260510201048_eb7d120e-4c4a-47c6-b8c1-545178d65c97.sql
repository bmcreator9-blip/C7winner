CREATE OR REPLACE FUNCTION public.gen_tx_code()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
  v_alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_rand  text := '';
  i       int;
BEGIN
  FOR i IN 1..8 LOOP
    v_rand := v_rand || substr(v_alpha, floor(random() * 32)::int + 1, 1);
  END LOOP;
  RETURN 'DTX-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || v_rand;
END;
$$;

ALTER TABLE public.crypto_deposits     DROP COLUMN IF EXISTS tx_code;
ALTER TABLE public.crypto_withdrawals  DROP COLUMN IF EXISTS tx_code;
ALTER TABLE public.casino_bets         DROP COLUMN IF EXISTS tx_code;
ALTER TABLE public.casino_transactions DROP COLUMN IF EXISTS tx_code;

ALTER TABLE public.crypto_deposits     ADD COLUMN tx_code text DEFAULT public.gen_tx_code();
ALTER TABLE public.crypto_withdrawals  ADD COLUMN tx_code text DEFAULT public.gen_tx_code();
ALTER TABLE public.casino_bets         ADD COLUMN tx_code text DEFAULT public.gen_tx_code();
ALTER TABLE public.casino_transactions ADD COLUMN tx_code text DEFAULT public.gen_tx_code();

UPDATE public.crypto_deposits     SET tx_code = public.gen_tx_code();
UPDATE public.crypto_withdrawals  SET tx_code = public.gen_tx_code();
UPDATE public.casino_bets         SET tx_code = public.gen_tx_code();
UPDATE public.casino_transactions SET tx_code = public.gen_tx_code();

ALTER TABLE public.crypto_deposits     ALTER COLUMN tx_code SET NOT NULL;
ALTER TABLE public.crypto_withdrawals  ALTER COLUMN tx_code SET NOT NULL;
ALTER TABLE public.casino_bets         ALTER COLUMN tx_code SET NOT NULL;
ALTER TABLE public.casino_transactions ALTER COLUMN tx_code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS crypto_deposits_tx_code_uniq     ON public.crypto_deposits(tx_code);
CREATE UNIQUE INDEX IF NOT EXISTS crypto_withdrawals_tx_code_uniq  ON public.crypto_withdrawals(tx_code);
CREATE UNIQUE INDEX IF NOT EXISTS casino_bets_tx_code_uniq         ON public.casino_bets(tx_code);
CREATE UNIQUE INDEX IF NOT EXISTS casino_transactions_tx_code_uniq ON public.casino_transactions(tx_code);