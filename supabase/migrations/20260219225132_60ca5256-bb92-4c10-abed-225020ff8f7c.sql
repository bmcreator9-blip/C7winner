
-- ============================================
-- DTX CASINO - DATABASE SCHEMA
-- ============================================

-- 1. CASINO WALLETS
CREATE TABLE public.casino_wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  balance DECIMAL(20,8) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USDT',
  total_deposited DECIMAL(20,8) DEFAULT 0,
  total_withdrawn DECIMAL(20,8) DEFAULT 0,
  total_wagered DECIMAL(20,8) DEFAULT 0,
  total_won DECIMAL(20,8) DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(user_id, currency)
);

-- 2. GAME SESSIONS
CREATE TABLE public.game_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  game_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  server_seed TEXT NOT NULL,
  server_seed_hash TEXT NOT NULL,
  client_seed TEXT NOT NULL DEFAULT 'default',
  nonce INTEGER NOT NULL DEFAULT 0,
  bet_amount DECIMAL(20,8) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USDT',
  multiplier DECIMAL(10,4),
  payout DECIMAL(20,8) DEFAULT 0,
  profit DECIMAL(20,8) DEFAULT 0,
  game_data JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now(),
  completed_at TIMESTAMPTZ
);

-- 3. CASINO BETS
CREATE TABLE public.casino_bets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID REFERENCES public.game_sessions(id) NOT NULL,
  user_id UUID NOT NULL,
  game_type TEXT NOT NULL,
  bet_amount DECIMAL(20,8) NOT NULL,
  multiplier DECIMAL(10,4),
  payout DECIMAL(20,8) DEFAULT 0,
  profit DECIMAL(20,8) DEFAULT 0,
  result JSONB DEFAULT '{}',
  is_win BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 4. CRASH ROUNDS
CREATE TABLE public.crash_rounds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  round_number SERIAL,
  crash_point DECIMAL(10,4) NOT NULL,
  server_seed TEXT NOT NULL,
  server_seed_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting',
  started_at TIMESTAMPTZ,
  crashed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 5. CRASH BETS
CREATE TABLE public.crash_bets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id UUID REFERENCES public.crash_rounds(id) NOT NULL,
  user_id UUID NOT NULL,
  bet_amount DECIMAL(20,8) NOT NULL,
  auto_cashout DECIMAL(10,4),
  cashout_at DECIMAL(10,4),
  payout DECIMAL(20,8) DEFAULT 0,
  status TEXT DEFAULT 'pending',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 6. CASINO TRANSACTIONS
CREATE TABLE public.casino_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  type TEXT NOT NULL,
  amount DECIMAL(20,8) NOT NULL,
  currency TEXT DEFAULT 'USDT',
  reference_id UUID,
  balance_before DECIMAL(20,8),
  balance_after DECIMAL(20,8),
  description TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. FAIR SEEDS
CREATE TABLE public.fair_seeds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  server_seed TEXT NOT NULL,
  server_seed_hash TEXT NOT NULL,
  client_seed TEXT NOT NULL DEFAULT 'default',
  nonce INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  revealed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 8. INDEXES
CREATE INDEX idx_casino_wallets_user ON public.casino_wallets(user_id);
CREATE INDEX idx_game_sessions_user ON public.game_sessions(user_id);
CREATE INDEX idx_game_sessions_type ON public.game_sessions(game_type);
CREATE INDEX idx_game_sessions_status ON public.game_sessions(status);
CREATE INDEX idx_casino_bets_user ON public.casino_bets(user_id);
CREATE INDEX idx_casino_bets_session ON public.casino_bets(session_id);
CREATE INDEX idx_crash_bets_round ON public.crash_bets(round_id);
CREATE INDEX idx_crash_bets_user ON public.crash_bets(user_id);
CREATE INDEX idx_casino_tx_user ON public.casino_transactions(user_id);
CREATE INDEX idx_casino_tx_type ON public.casino_transactions(type);
CREATE INDEX idx_fair_seeds_user ON public.fair_seeds(user_id, is_active);

-- 9. AUTO-UPDATE timestamp trigger
CREATE TRIGGER casino_wallets_updated
  BEFORE UPDATE ON public.casino_wallets
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 10. VALIDATION TRIGGERS (instead of CHECK constraints)
CREATE OR REPLACE FUNCTION public.validate_casino_wallet_balance()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.balance < 0 THEN
    RAISE EXCEPTION 'Balance cannot be negative';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER check_casino_wallet_balance
  BEFORE INSERT OR UPDATE ON public.casino_wallets
  FOR EACH ROW EXECUTE FUNCTION public.validate_casino_wallet_balance();

CREATE OR REPLACE FUNCTION public.validate_game_session()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status NOT IN ('active', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid game session status';
  END IF;
  IF NEW.game_type NOT IN ('crash', 'mines', 'plinko', 'dice', 'coinflip') THEN
    RAISE EXCEPTION 'Invalid game type';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER check_game_session
  BEFORE INSERT OR UPDATE ON public.game_sessions
  FOR EACH ROW EXECUTE FUNCTION public.validate_game_session();

-- 11. BALANCE UPDATE FUNCTION (atomic)
CREATE OR REPLACE FUNCTION public.update_casino_balance(
  p_user_id UUID,
  p_amount DECIMAL,
  p_type TEXT,
  p_reference_id UUID DEFAULT NULL,
  p_description TEXT DEFAULT NULL
) RETURNS DECIMAL AS $$
DECLARE
  v_balance_before DECIMAL;
  v_balance_after DECIMAL;
BEGIN
  SELECT balance INTO v_balance_before
  FROM public.casino_wallets
  WHERE user_id = p_user_id AND currency = 'USDT'
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.casino_wallets (user_id, balance, currency)
    VALUES (p_user_id, 0, 'USDT');
    v_balance_before := 0;
  END IF;

  v_balance_after := v_balance_before + p_amount;

  IF v_balance_after < 0 THEN
    RAISE EXCEPTION 'Insufficient balance';
  END IF;

  UPDATE public.casino_wallets
  SET balance = v_balance_after,
      total_wagered = CASE WHEN p_type = 'bet' THEN total_wagered + ABS(p_amount) ELSE total_wagered END,
      total_won = CASE WHEN p_type = 'win' THEN total_won + p_amount ELSE total_won END
  WHERE user_id = p_user_id AND currency = 'USDT';

  INSERT INTO public.casino_transactions (user_id, type, amount, currency, reference_id, balance_before, balance_after, description)
  VALUES (p_user_id, p_type, p_amount, 'USDT', p_reference_id, v_balance_before, v_balance_after, p_description);

  RETURN v_balance_after;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 12. RLS POLICIES
ALTER TABLE public.casino_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.casino_bets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crash_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crash_bets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.casino_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fair_seeds ENABLE ROW LEVEL SECURITY;

-- Casino wallets: users view own
CREATE POLICY "Users view own casino wallet" ON public.casino_wallets FOR SELECT USING (auth.uid() = user_id);

-- Game sessions: users view own
CREATE POLICY "Users view own game sessions" ON public.game_sessions FOR SELECT USING (auth.uid() = user_id);

-- Casino bets: users view own
CREATE POLICY "Users view own casino bets" ON public.casino_bets FOR SELECT USING (auth.uid() = user_id);

-- Crash rounds: public read
CREATE POLICY "Anyone can view crash rounds" ON public.crash_rounds FOR SELECT USING (true);

-- Crash bets: public read for leaderboard
CREATE POLICY "Anyone can view crash bets" ON public.crash_bets FOR SELECT USING (true);

-- Casino transactions: users view own
CREATE POLICY "Users view own casino transactions" ON public.casino_transactions FOR SELECT USING (auth.uid() = user_id);

-- Fair seeds: users view and update own
CREATE POLICY "Users view own fair seeds" ON public.fair_seeds FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users update own client seed" ON public.fair_seeds FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Admin policies
CREATE POLICY "Admins view all casino wallets" ON public.casino_wallets FOR SELECT USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins view all game sessions" ON public.game_sessions FOR SELECT USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins view all casino bets" ON public.casino_bets FOR SELECT USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins view all casino transactions" ON public.casino_transactions FOR SELECT USING (public.has_role(auth.uid(), 'admin'));
