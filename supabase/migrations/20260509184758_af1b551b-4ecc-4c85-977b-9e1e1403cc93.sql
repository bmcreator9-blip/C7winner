
CREATE SEQUENCE IF NOT EXISTS public.user_wallet_index_seq START WITH 1;

CREATE TABLE IF NOT EXISTS public.user_deposit_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  chain text NOT NULL,
  address text NOT NULL UNIQUE,
  derivation_index bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, chain)
);

CREATE INDEX IF NOT EXISTS idx_uda_address ON public.user_deposit_addresses (address);
CREATE INDEX IF NOT EXISTS idx_uda_user ON public.user_deposit_addresses (user_id);

ALTER TABLE public.user_deposit_addresses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view own deposit addresses"
  ON public.user_deposit_addresses FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Admins view all deposit addresses"
  ON public.user_deposit_addresses FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Block client inserts on deposit addresses"
  ON public.user_deposit_addresses AS RESTRICTIVE FOR INSERT
  TO anon, authenticated
  WITH CHECK (false);

CREATE POLICY "Block client updates on deposit addresses"
  ON public.user_deposit_addresses AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE POLICY "Block client deletes on deposit addresses"
  ON public.user_deposit_addresses AS RESTRICTIVE FOR DELETE
  TO anon, authenticated
  USING (false);
