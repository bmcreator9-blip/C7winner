CREATE TABLE IF NOT EXISTS public.razorpay_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  razorpay_order_id text NOT NULL UNIQUE,
  razorpay_payment_id text UNIQUE,
  amount_inr numeric(14,2) NOT NULL CHECK (amount_inr > 0),
  amount_usdt numeric(20,8) NOT NULL CHECK (amount_usdt > 0),
  inr_per_usdt numeric(10,4) NOT NULL DEFAULT 83,
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created','paid','failed','refunded')),
  method text,
  credited boolean NOT NULL DEFAULT false,
  credited_at timestamptz,
  notes jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_razorpay_orders_user ON public.razorpay_orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_razorpay_orders_payment ON public.razorpay_orders(razorpay_payment_id);

ALTER TABLE public.razorpay_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users read own razorpay orders"
  ON public.razorpay_orders FOR SELECT
  USING (auth.uid() = user_id);

-- No client INSERT/UPDATE/DELETE policies — service role only via edge functions.
CREATE TRIGGER trg_razorpay_orders_updated_at
  BEFORE UPDATE ON public.razorpay_orders
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();