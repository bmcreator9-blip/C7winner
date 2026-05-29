
-- Platform wallets (hot/cold wallet balances per chain)
CREATE TABLE public.platform_wallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_type text NOT NULL CHECK (wallet_type IN ('hot', 'cold')),
  chain text NOT NULL,
  balance numeric NOT NULL DEFAULT 0,
  wallet_address text,
  min_balance_alert numeric NOT NULL DEFAULT 1000,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(wallet_type, chain)
);

ALTER TABLE public.platform_wallets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view platform wallets" ON public.platform_wallets
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can manage platform wallets" ON public.platform_wallets
  FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

-- Seed default hot/cold wallets
INSERT INTO public.platform_wallets (wallet_type, chain, balance, min_balance_alert) VALUES
  ('hot', 'TRC20', 5000, 1000),
  ('hot', 'ERC20', 3000, 1000),
  ('hot', 'BTC', 2000, 500),
  ('hot', 'BEP20', 1500, 500),
  ('cold', 'TRC20', 50000, 5000),
  ('cold', 'ERC20', 30000, 5000),
  ('cold', 'BTC', 20000, 5000),
  ('cold', 'BEP20', 10000, 5000);

-- User deposit addresses (unique per user per chain)
CREATE TABLE public.user_deposit_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  chain text NOT NULL,
  address text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, chain)
);

ALTER TABLE public.user_deposit_addresses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own deposit addresses" ON public.user_deposit_addresses
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Admins can view all deposit addresses" ON public.user_deposit_addresses
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

-- Deposit monitors (blockchain deposit tracking)
CREATE TABLE public.deposit_monitors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  chain text NOT NULL,
  tx_hash text,
  amount numeric,
  confirmations integer NOT NULL DEFAULT 0,
  required_confirmations integer NOT NULL DEFAULT 6,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirming', 'confirmed', 'credited', 'failed')),
  deposit_address text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  credited_at timestamptz
);

ALTER TABLE public.deposit_monitors ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own deposits" ON public.deposit_monitors
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Admins can view all deposits" ON public.deposit_monitors
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can manage deposits" ON public.deposit_monitors
  FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

-- Enable realtime for deposit_monitors
ALTER PUBLICATION supabase_realtime ADD TABLE public.deposit_monitors;

-- Platform revenue (daily profit tracking)
CREATE TABLE public.platform_revenue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  date date NOT NULL UNIQUE,
  total_wagered numeric NOT NULL DEFAULT 0,
  total_payouts numeric NOT NULL DEFAULT 0,
  ggr numeric NOT NULL DEFAULT 0,
  withdrawal_fees numeric NOT NULL DEFAULT 0,
  net_revenue numeric NOT NULL DEFAULT 0,
  game_revenue jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_revenue ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view revenue" ON public.platform_revenue
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can manage revenue" ON public.platform_revenue
  FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

-- Owner withdrawals (owner profit withdrawal history)
CREATE TABLE public.owner_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  amount numeric NOT NULL,
  chain text NOT NULL,
  to_address text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  tx_hash text,
  initiated_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

ALTER TABLE public.owner_withdrawals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view owner withdrawals" ON public.owner_withdrawals
  FOR SELECT USING (has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can manage owner withdrawals" ON public.owner_withdrawals
  FOR ALL USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

-- Treasury summary view
CREATE OR REPLACE VIEW public.treasury_summary AS
SELECT
  COALESCE((SELECT SUM(balance) FROM public.platform_wallets WHERE wallet_type = 'hot'), 0) AS total_hot,
  COALESCE((SELECT SUM(balance) FROM public.platform_wallets WHERE wallet_type = 'cold'), 0) AS total_cold,
  COALESCE((SELECT SUM(balance) FROM public.platform_wallets), 0) AS total_platform_funds,
  COALESCE((SELECT SUM(balance) FROM public.casino_wallets), 0) AS total_user_balances,
  COALESCE((SELECT SUM(amount) FROM public.crypto_withdrawals WHERE status = 'pending'), 0) AS pending_withdrawals,
  COALESCE((SELECT SUM(balance) FROM public.platform_wallets), 0) 
    - COALESCE((SELECT SUM(balance) FROM public.casino_wallets), 0)
    - COALESCE((SELECT SUM(amount) FROM public.crypto_withdrawals WHERE status = 'pending'), 0) AS available_profit;

-- RPC to check hot wallet alerts
CREATE OR REPLACE FUNCTION public.check_hot_wallet_alerts()
RETURNS TABLE(chain text, balance numeric, min_balance_alert numeric, is_low boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT 
    pw.chain,
    pw.balance,
    pw.min_balance_alert,
    pw.balance < pw.min_balance_alert AS is_low
  FROM public.platform_wallets pw
  WHERE pw.wallet_type = 'hot';
$$;
