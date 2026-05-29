
-- =========================================
-- Lucky Wheel
-- =========================================
CREATE TABLE IF NOT EXISTS public.wheel_spins (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL,
  prize_type  text NOT NULL,
  prize_amount numeric NOT NULL DEFAULT 0,
  spin_date   date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS wheel_spins_user_day_uniq
  ON public.wheel_spins (user_id, spin_date);

ALTER TABLE public.wheel_spins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users read own spins" ON public.wheel_spins;
CREATE POLICY "users read own spins"
  ON public.wheel_spins FOR SELECT
  USING (auth.uid() = user_id);

-- =========================================
-- daily_wheel_spin RPC
-- =========================================
CREATE OR REPLACE FUNCTION public.daily_wheel_spin()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  today date := (now() AT TIME ZONE 'UTC')::date;
  already_spun int;
  roll numeric;
  prize_amount numeric;
  prize_type text;
  new_balance numeric;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'auth required';
  END IF;

  SELECT count(*) INTO already_spun
    FROM public.wheel_spins
    WHERE user_id = uid AND spin_date = today;

  IF already_spun > 0 THEN
    RAISE EXCEPTION 'already_spun_today';
  END IF;

  -- Weighted prize roll (0-100)
  roll := floor(random() * 100);
  IF roll < 40 THEN
    prize_amount := 1;  prize_type := 'usdt';
  ELSIF roll < 70 THEN
    prize_amount := 2;  prize_type := 'usdt';
  ELSIF roll < 88 THEN
    prize_amount := 5;  prize_type := 'usdt';
  ELSIF roll < 97 THEN
    prize_amount := 10; prize_type := 'usdt';
  ELSIF roll < 99 THEN
    prize_amount := 50; prize_type := 'usdt';
  ELSE
    prize_amount := 0;  prize_type := 'bonus_spin';
  END IF;

  INSERT INTO public.wheel_spins(user_id, prize_type, prize_amount, spin_date)
    VALUES (uid, prize_type, prize_amount, today);

  IF prize_amount > 0 THEN
    UPDATE public.casino_wallets
      SET balance = COALESCE(balance, 0) + prize_amount,
          updated_at = now()
      WHERE user_id = uid
      RETURNING balance INTO new_balance;
  END IF;

  RETURN jsonb_build_object(
    'prize_type', prize_type,
    'prize_amount', prize_amount,
    'new_balance', COALESCE(new_balance, 0)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.daily_wheel_spin() TO authenticated;

-- =========================================
-- admin_reset_user_balance RPC
-- =========================================
CREATE OR REPLACE FUNCTION public.admin_reset_user_balance(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  UPDATE public.casino_wallets
    SET balance = 0,
        total_deposited = 0,
        total_won = 0,
        updated_at = now()
    WHERE user_id = target_user_id;

  INSERT INTO public.audit_logs(action, actor_id, target_id, details)
    VALUES ('admin_reset_balance', auth.uid(), target_user_id,
            jsonb_build_object('reason','dev_data_cleanup'));
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_reset_user_balance(uuid) TO authenticated;

-- =========================================
-- One-off: reset dev account balance
-- =========================================
DO $$
DECLARE
  dev_uid uuid;
BEGIN
  SELECT id INTO dev_uid FROM auth.users WHERE email = 'gamingstress9555@gmail.com' LIMIT 1;
  IF dev_uid IS NOT NULL THEN
    UPDATE public.casino_wallets
      SET balance = 0, total_deposited = 0, total_won = 0, updated_at = now()
      WHERE user_id = dev_uid;
  END IF;
END $$;
