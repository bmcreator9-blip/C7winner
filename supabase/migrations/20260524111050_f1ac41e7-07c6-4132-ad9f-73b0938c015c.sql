
CREATE TABLE IF NOT EXISTS public.fiat_deposits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  provider text NOT NULL DEFAULT 'razorpay',
  provider_order_id text NOT NULL,
  provider_payment_id text,
  provider_signature text,
  amount_inr numeric NOT NULL CHECK (amount_inr > 0),
  credited_amount numeric NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created','paid','failed','credited','refunded')),
  receipt text,
  notes jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  credited_at timestamptz,
  UNIQUE (provider, provider_order_id)
);

CREATE INDEX IF NOT EXISTS idx_fiat_deposits_user ON public.fiat_deposits(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fiat_deposits_payment ON public.fiat_deposits(provider_payment_id);

ALTER TABLE public.fiat_deposits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own fiat deposits" ON public.fiat_deposits;
CREATE POLICY "Users can view own fiat deposits"
  ON public.fiat_deposits FOR SELECT
  USING (auth.uid() = user_id);

-- Updated-at trigger
DROP TRIGGER IF EXISTS trg_fiat_deposits_updated_at ON public.fiat_deposits;
CREATE TRIGGER trg_fiat_deposits_updated_at
  BEFORE UPDATE ON public.fiat_deposits
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Idempotent credit RPC: only crediting once per order
CREATE OR REPLACE FUNCTION public.rpc_credit_fiat_deposit(
  _provider text,
  _order_id text,
  _payment_id text,
  _signature text,
  _amount_inr numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _dep public.fiat_deposits%ROWTYPE;
  _credit numeric;
BEGIN
  SELECT * INTO _dep
  FROM public.fiat_deposits
  WHERE provider = _provider AND provider_order_id = _order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'order_not_found');
  END IF;

  IF _dep.status = 'credited' THEN
    RETURN jsonb_build_object('ok', true, 'already_credited', true, 'deposit_id', _dep.id);
  END IF;

  -- amount sanity (paise rounding tolerance)
  IF abs(_dep.amount_inr - _amount_inr) > 1 THEN
    UPDATE public.fiat_deposits
      SET status = 'failed', notes = coalesce(notes,'{}'::jsonb) || jsonb_build_object('mismatch_amount', _amount_inr)
      WHERE id = _dep.id;
    RETURN jsonb_build_object('ok', false, 'error', 'amount_mismatch');
  END IF;

  _credit := _dep.amount_inr;

  -- Ensure wallet exists
  INSERT INTO public.casino_wallets (user_id, currency, balance)
  VALUES (_dep.user_id, 'INR', 0)
  ON CONFLICT DO NOTHING;

  UPDATE public.casino_wallets
    SET balance = balance + _credit,
        total_deposited = coalesce(total_deposited,0) + _credit,
        updated_at = now()
    WHERE user_id = _dep.user_id;

  UPDATE public.fiat_deposits
    SET status = 'credited',
        provider_payment_id = coalesce(_payment_id, provider_payment_id),
        provider_signature = coalesce(_signature, provider_signature),
        credited_amount = _credit,
        credited_at = now()
    WHERE id = _dep.id;

  RETURN jsonb_build_object('ok', true, 'deposit_id', _dep.id, 'credited', _credit);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_credit_fiat_deposit(text,text,text,text,numeric) FROM public;
