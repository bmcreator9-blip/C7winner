ALTER TABLE public.razorpay_orders
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS amount numeric(20,4);

UPDATE public.razorpay_orders SET amount = amount_inr WHERE amount IS NULL;