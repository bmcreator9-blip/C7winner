
-- ============================================================
-- PHASE 1A: WALLET HARDENING (C7 schema uses NUMERIC, not _cents)
-- ============================================================

ALTER TABLE public.casino_wallets
  ADD COLUMN IF NOT EXISTS locked_balance NUMERIC NOT NULL DEFAULT 0
    CHECK (locked_balance >= 0);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'casino_wallets_balance_non_negative'
  ) THEN
    ALTER TABLE public.casino_wallets
      ADD CONSTRAINT casino_wallets_balance_non_negative CHECK (balance >= 0);
  END IF;
END $$;

-- ============================================================
-- PHASE 1B: TRANSACTION IDEMPOTENCY + LOOKUP INDEXES
-- (C7 uses `type` not `kind`; `reference_id` is UUID and already exists)
-- ============================================================

ALTER TABLE public.casino_transactions
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS game_type TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ct_idempotency
  ON public.casino_transactions(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ct_user_created
  ON public.casino_transactions(user_id, created_at DESC);

-- ============================================================
-- PHASE 1C: NEW TABLES
-- ============================================================

-- Rate limits per user
CREATE TABLE IF NOT EXISTS public.user_rate_limits (
  user_id                 UUID PRIMARY KEY,
  bets_last_hour          INT NOT NULL DEFAULT 0,
  bets_hour_window_start  TIMESTAMPTZ NOT NULL DEFAULT now(),
  active_games            INT NOT NULL DEFAULT 0,
  withdrawals_today       INT NOT NULL DEFAULT 0,
  withdrawals_day_start   DATE NOT NULL DEFAULT CURRENT_DATE,
  deposits_today          INT NOT NULL DEFAULT 0,
  deposits_day_start      DATE NOT NULL DEFAULT CURRENT_DATE,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.user_rate_limits ENABLE ROW LEVEL SECURITY;

-- Payout holds (treasury approval queue) — NUMERIC + UUID reference_id to match C7
CREATE TABLE IF NOT EXISTS public.payout_holds (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL,
  amount        NUMERIC NOT NULL CHECK (amount > 0),
  hold_type     TEXT NOT NULL CHECK (hold_type IN ('cashout','withdrawal','trade_pnl','jackpot')),
  reference_id  UUID,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewed_by   UUID,
  reviewed_at   TIMESTAMPTZ,
  review_note   TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.payout_holds ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_payout_holds_user ON public.payout_holds(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payout_holds_pending
  ON public.payout_holds(created_at) WHERE status = 'pending';

-- Mines game state (persisted server-side)
CREATE TABLE IF NOT EXISTS public.mines_games (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL,
  bet_amount      NUMERIC NOT NULL CHECK (bet_amount > 0),
  mines_count     INT NOT NULL CHECK (mines_count BETWEEN 1 AND 24),
  mine_positions  INT[] NOT NULL,
  revealed_tiles  INT[] NOT NULL DEFAULT '{}',
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active','cashed_out','busted','expired')),
  server_seed     TEXT NOT NULL,
  client_seed     TEXT NOT NULL,
  nonce           INT NOT NULL,
  multiplier      NUMERIC NOT NULL DEFAULT 1.0,
  payout          NUMERIC,
  idempotency_key TEXT UNIQUE NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at    TIMESTAMPTZ
);
ALTER TABLE public.mines_games ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_mines_user_active
  ON public.mines_games(user_id) WHERE status = 'active';

-- System config (server-side limits)
CREATE TABLE IF NOT EXISTS public.system_config (
  key   TEXT PRIMARY KEY,
  value NUMERIC NOT NULL
);
ALTER TABLE public.system_config ENABLE ROW LEVEL SECURITY;

INSERT INTO public.system_config (key, value) VALUES
  ('max_bet',                       10000),
  ('min_bet',                       0.10),
  ('max_bets_per_hour',             200),
  ('max_active_games',              3),
  ('max_withdrawals_per_day',       5),
  ('max_deposits_per_day',          20),
  ('treasury_review_threshold',     5000),
  ('max_withdrawal',                50000),
  ('min_withdrawal',                10)
ON CONFLICT (key) DO NOTHING;

-- ============================================================
-- PHASE 1D: RLS POLICIES
-- ============================================================

DROP POLICY IF EXISTS "users_read_own_rate_limits" ON public.user_rate_limits;
CREATE POLICY "users_read_own_rate_limits" ON public.user_rate_limits
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "deny client rate_limits write" ON public.user_rate_limits;
CREATE POLICY "deny client rate_limits write" ON public.user_rate_limits
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "users_read_own_holds" ON public.payout_holds;
CREATE POLICY "users_read_own_holds" ON public.payout_holds
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "admins_manage_holds" ON public.payout_holds;
CREATE POLICY "admins_manage_holds" ON public.payout_holds
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "deny client holds write" ON public.payout_holds;
CREATE POLICY "deny client holds write" ON public.payout_holds
  AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "users_read_own_mines" ON public.mines_games;
CREATE POLICY "users_read_own_mines" ON public.mines_games
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "deny client mines write" ON public.mines_games;
CREATE POLICY "deny client mines write" ON public.mines_games
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "admins_read_system_config" ON public.system_config;
CREATE POLICY "admins_read_system_config" ON public.system_config
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "deny client system_config write" ON public.system_config;
CREATE POLICY "deny client system_config write" ON public.system_config
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
