
-- ============================================================
-- TELEGRAM CHANNELS CONFIG
-- ============================================================
CREATE TABLE IF NOT EXISTS public.telegram_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_username text NOT NULL UNIQUE,        -- e.g. '@slotswinne'
  channel_chat_id text,                          -- numeric -100... id, filled after first send
  display_name text,
  enabled boolean NOT NULL DEFAULT true,
  broadcast_big_wins boolean NOT NULL DEFAULT true,
  broadcast_jackpots boolean NOT NULL DEFAULT true,
  broadcast_promos boolean NOT NULL DEFAULT true,
  broadcast_leaderboard boolean NOT NULL DEFAULT true,
  big_win_threshold_usd numeric NOT NULL DEFAULT 50,
  last_big_win_id uuid,
  last_jackpot_id uuid,
  last_promo_id uuid,
  last_leaderboard_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_channels ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admins manage telegram_channels"
ON public.telegram_channels
FOR ALL
USING (public.has_role(auth.uid(), 'admin'))
WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Seed @slotswinne
INSERT INTO public.telegram_channels (channel_username, display_name, big_win_threshold_usd)
VALUES ('@slotswinne', 'Slots Winners', 50)
ON CONFLICT (channel_username) DO NOTHING;

-- ============================================================
-- BROADCAST QUEUE / LOG
-- ============================================================
CREATE TABLE IF NOT EXISTS public.telegram_channel_broadcasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id uuid NOT NULL REFERENCES public.telegram_channels(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('big_win','jackpot','promo','leaderboard','manual')),
  source_ref text,                               -- e.g. casino_transactions.id, jackpot_wins.id
  payload jsonb NOT NULL,
  rendered_text text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped')),
  attempts int NOT NULL DEFAULT 0,
  telegram_message_id bigint,
  last_error text,
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tcb_pending ON public.telegram_channel_broadcasts (status, scheduled_at) WHERE status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS uq_tcb_dedup ON public.telegram_channel_broadcasts (channel_id, kind, source_ref) WHERE source_ref IS NOT NULL;

ALTER TABLE public.telegram_channel_broadcasts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admins read telegram_channel_broadcasts"
ON public.telegram_channel_broadcasts
FOR SELECT
USING (public.has_role(auth.uid(), 'admin'));

-- writes go through service-role edge functions only (no policy needed)

-- ============================================================
-- REFERRAL REWARDS (deep-link /start ref_<uid>)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.referral_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_user_id uuid NOT NULL,
  referred_user_id uuid NOT NULL UNIQUE,
  source text NOT NULL DEFAULT 'telegram' CHECK (source IN ('telegram','web','other')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','qualified','paid','void')),
  reward_amount numeric NOT NULL DEFAULT 0,
  qualifying_deposit_amount numeric,
  qualified_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_refrew_referrer ON public.referral_rewards (referrer_user_id);
CREATE INDEX IF NOT EXISTS idx_refrew_status ON public.referral_rewards (status);

ALTER TABLE public.referral_rewards ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users see own referrals"
ON public.referral_rewards
FOR SELECT
USING (auth.uid() = referrer_user_id OR auth.uid() = referred_user_id);

CREATE POLICY "admins manage referral_rewards"
ON public.referral_rewards
FOR ALL
USING (public.has_role(auth.uid(), 'admin'))
WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- updated_at trigger
CREATE OR REPLACE FUNCTION public.tg_telegram_channels_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_telegram_channels_touch ON public.telegram_channels;
CREATE TRIGGER trg_telegram_channels_touch
BEFORE UPDATE ON public.telegram_channels
FOR EACH ROW EXECUTE FUNCTION public.tg_telegram_channels_touch();
