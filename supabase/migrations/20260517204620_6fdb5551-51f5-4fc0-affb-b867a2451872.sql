
-- 1) Profiles columns (telegram_chat_id already exists)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS referral_code TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS referred_by UUID REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS display_name TEXT,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS daily_streak INTEGER DEFAULT 0;

-- Backfill codes
UPDATE public.profiles
   SET referral_code = upper(substring(replace(gen_random_uuid()::text,'-',''),1,8))
 WHERE referral_code IS NULL;

-- Default for future rows
ALTER TABLE public.profiles
  ALTER COLUMN referral_code SET DEFAULT upper(substring(replace(gen_random_uuid()::text,'-',''),1,8));

-- 2) Referrals table
CREATE TABLE IF NOT EXISTS public.referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  referee_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  referrer_bonus NUMERIC NOT NULL DEFAULT 5.00,
  referee_bonus  NUMERIC NOT NULL DEFAULT 2.00,
  qualified_at TIMESTAMPTZ,
  rewarded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (referee_id),
  CHECK (referrer_id <> referee_id)
);

ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_see_own_referrals ON public.referrals;
CREATE POLICY users_see_own_referrals ON public.referrals
  FOR SELECT TO authenticated
  USING (referrer_id = auth.uid() OR referee_id = auth.uid());

-- 3) Daily bonus claims (one per UTC day)
CREATE TABLE IF NOT EXISTS public.daily_bonus_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claim_date DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'UTC')::date),
  streak_day INTEGER NOT NULL DEFAULT 1,
  amount NUMERIC NOT NULL,
  UNIQUE (user_id, claim_date)
);

ALTER TABLE public.daily_bonus_claims ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_see_own_bonuses ON public.daily_bonus_claims;
CREATE POLICY users_see_own_bonuses ON public.daily_bonus_claims
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- 4) Capture referrer on signup (uses raw_user_meta_data->>'ref_code')
CREATE OR REPLACE FUNCTION public.handle_new_user_referral()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_code TEXT;
  v_ref UUID;
BEGIN
  v_code := upper(coalesce(NEW.raw_user_meta_data->>'ref_code', ''));
  IF v_code = '' THEN RETURN NEW; END IF;
  SELECT id INTO v_ref FROM public.profiles WHERE referral_code = v_code AND id <> NEW.id;
  IF v_ref IS NULL THEN RETURN NEW; END IF;
  UPDATE public.profiles SET referred_by = v_ref WHERE id = NEW.id;
  INSERT INTO public.referrals (referrer_id, referee_id)
  VALUES (v_ref, NEW.id) ON CONFLICT (referee_id) DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_referral ON auth.users;
CREATE TRIGGER on_auth_user_referral
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_referral();

-- 5) Daily bonus RPC
CREATE OR REPLACE FUNCTION public.claim_daily_bonus()
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_user UUID := auth.uid();
  v_today DATE := (now() AT TIME ZONE 'UTC')::date;
  v_last public.daily_bonus_claims%ROWTYPE;
  v_streak INT;
  v_amount NUMERIC;
  v_balance NUMERIC;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT * INTO v_last FROM public.daily_bonus_claims
   WHERE user_id = v_user ORDER BY claim_date DESC LIMIT 1;

  IF FOUND AND v_last.claim_date = v_today THEN
    RETURN json_build_object('success', false, 'message', 'Already claimed today');
  END IF;

  IF v_last.claim_date IS NULL OR v_last.claim_date < v_today - 1 THEN
    v_streak := 1;
  ELSE
    v_streak := v_last.streak_day + 1;
  END IF;

  v_amount := CASE
    WHEN v_streak >= 30 THEN 5.00
    WHEN v_streak >= 7  THEN 1.00
    WHEN v_streak >= 3  THEN 0.25
    ELSE 0.10
  END;

  INSERT INTO public.daily_bonus_claims(user_id, streak_day, amount, claim_date)
  VALUES (v_user, v_streak, v_amount, v_today);

  v_balance := public.update_casino_balance(
    v_user, v_amount, 'bonus', NULL, format('Day %s daily login bonus', v_streak)
  );

  UPDATE public.profiles
     SET daily_streak = v_streak, last_login_at = now()
   WHERE id = v_user;

  RETURN json_build_object('success', true, 'amount', v_amount,
                           'streak', v_streak, 'balance', v_balance);
END $$;

-- 6) Qualify referral (called from deposit flow). Idempotent.
CREATE OR REPLACE FUNCTION public.qualify_referral(p_referee_id UUID)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v public.referrals%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.referrals
   WHERE referee_id = p_referee_id AND status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'No pending referral');
  END IF;

  PERFORM public.update_casino_balance(
    v.referrer_id, v.referrer_bonus, 'bonus', v.id,
    'Referral reward: friend made first deposit');
  PERFORM public.update_casino_balance(
    v.referee_id, v.referee_bonus, 'bonus', v.id,
    'Welcome referral bonus');

  UPDATE public.referrals
     SET status='rewarded', qualified_at=now(), rewarded_at=now()
   WHERE id = v.id;

  INSERT INTO public.notifications(user_id, title, body, level)
  VALUES
    (v.referrer_id, '🎉 Referral Bonus!',
     format('Your friend just made their first deposit. $%s USDT added to your wallet.', v.referrer_bonus), 'success'),
    (v.referee_id, '🎁 Welcome Bonus!',
     format('$%s USDT referral bonus added to your wallet!', v.referee_bonus), 'success');

  RETURN json_build_object('success', true,
    'referrer_id', v.referrer_id, 'referrer_bonus', v.referrer_bonus,
    'referee_bonus', v.referee_bonus);
END $$;

-- 7) Referral stats RPC
CREATE OR REPLACE FUNCTION public.get_referral_stats()
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_user UUID := auth.uid();
  v_code TEXT;
  v_total INT;
  v_rewarded INT;
  v_pending INT;
  v_earned NUMERIC;
  v_pending_amt NUMERIC;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  SELECT referral_code INTO v_code FROM public.profiles WHERE id = v_user;

  SELECT COUNT(*),
         COUNT(*) FILTER (WHERE status='rewarded'),
         COUNT(*) FILTER (WHERE status='pending'),
         COALESCE(SUM(referrer_bonus) FILTER (WHERE status='rewarded'),0),
         COALESCE(SUM(referrer_bonus) FILTER (WHERE status='pending'),0)
    INTO v_total, v_rewarded, v_pending, v_earned, v_pending_amt
    FROM public.referrals WHERE referrer_id = v_user;

  RETURN json_build_object(
    'referral_code', v_code,
    'referral_url', 'https://dreamcoin74.com/?ref=' || COALESCE(v_code,''),
    'total_referred', v_total,
    'rewarded', v_rewarded,
    'pending', v_pending,
    'total_earned', v_earned,
    'pending_rewards', v_pending_amt
  );
END $$;
