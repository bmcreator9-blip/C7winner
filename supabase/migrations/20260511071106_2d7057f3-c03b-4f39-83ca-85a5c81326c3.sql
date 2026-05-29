CREATE TABLE IF NOT EXISTS public.ccavenue_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id text NOT NULL UNIQUE,
  user_id uuid NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','success','failed','aborted')),
  tracking_id text,
  response_data jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_ccavenue_orders_user ON public.ccavenue_orders (user_id, created_at DESC);

ALTER TABLE public.ccavenue_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view own ccavenue orders"
  ON public.ccavenue_orders FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Admins view all ccavenue orders"
  ON public.ccavenue_orders FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
