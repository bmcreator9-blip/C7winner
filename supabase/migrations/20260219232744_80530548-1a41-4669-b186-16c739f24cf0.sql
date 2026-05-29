
-- Crypto deposit requests (mock addresses, tracks status)
CREATE TABLE public.crypto_deposits (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  chain TEXT NOT NULL, -- 'USDT_TRC20', 'USDT_ERC20', 'BTC', 'ETH', 'BNB', 'SOL', 'LTC'
  deposit_address TEXT NOT NULL,
  amount NUMERIC,
  tx_hash TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, confirmed, credited, expired
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at TIMESTAMPTZ,
  credited_at TIMESTAMPTZ
);

ALTER TABLE public.crypto_deposits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own deposits" ON public.crypto_deposits FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create deposit requests" ON public.crypto_deposits FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Admins can view all deposits" ON public.crypto_deposits FOR SELECT USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins can update deposits" ON public.crypto_deposits FOR UPDATE USING (public.has_role(auth.uid(), 'admin'));

-- Crypto withdrawal requests
CREATE TABLE public.crypto_withdrawals (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  chain TEXT NOT NULL, -- 'USDT_TRC20', 'BTC', 'ETH'
  to_address TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  fee NUMERIC NOT NULL DEFAULT 1.0,
  net_amount NUMERIC GENERATED ALWAYS AS (amount - fee) STORED,
  tx_hash TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, processing, completed, rejected
  reviewed_by UUID,
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);

ALTER TABLE public.crypto_withdrawals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own withdrawals" ON public.crypto_withdrawals FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create withdrawals" ON public.crypto_withdrawals FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Admins can view all withdrawals" ON public.crypto_withdrawals FOR SELECT USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins can update withdrawals" ON public.crypto_withdrawals FOR UPDATE USING (public.has_role(auth.uid(), 'admin'));

-- Responsible gaming settings
CREATE TABLE public.casino_settings (
  user_id UUID NOT NULL PRIMARY KEY,
  daily_deposit_limit NUMERIC,
  daily_loss_limit NUMERIC,
  session_time_limit INTEGER, -- minutes
  self_excluded_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.casino_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own settings" ON public.casino_settings FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own settings" ON public.casino_settings FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own settings" ON public.casino_settings FOR UPDATE USING (auth.uid() = user_id);

CREATE TRIGGER update_casino_settings_updated_at BEFORE UPDATE ON public.casino_settings FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
