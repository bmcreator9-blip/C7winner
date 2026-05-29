
CREATE OR REPLACE FUNCTION public.attach_referrer(p_code TEXT)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_user UUID := auth.uid();
  v_ref UUID;
  v_existing UUID;
  v_code TEXT := upper(coalesce(p_code,''));
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF v_code = '' THEN RETURN json_build_object('success', false, 'message', 'No code'); END IF;

  SELECT referred_by INTO v_existing FROM public.profiles WHERE id = v_user;
  IF v_existing IS NOT NULL THEN
    RETURN json_build_object('success', false, 'message', 'Already referred');
  END IF;

  SELECT id INTO v_ref FROM public.profiles WHERE referral_code = v_code AND id <> v_user;
  IF v_ref IS NULL THEN
    RETURN json_build_object('success', false, 'message', 'Invalid code');
  END IF;

  UPDATE public.profiles SET referred_by = v_ref WHERE id = v_user;
  INSERT INTO public.referrals(referrer_id, referee_id)
  VALUES (v_ref, v_user) ON CONFLICT (referee_id) DO NOTHING;
  RETURN json_build_object('success', true);
END $$;

-- Re-create qualify_referral with deposit-threshold check baked in
CREATE OR REPLACE FUNCTION public.qualify_referral(p_referee_id UUID)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v public.referrals%ROWTYPE;
  v_deposited NUMERIC;
BEGIN
  IF p_referee_id IS NULL THEN
    p_referee_id := auth.uid();
  END IF;
  IF p_referee_id IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT * INTO v FROM public.referrals
   WHERE referee_id = p_referee_id AND status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'No pending referral');
  END IF;

  SELECT COALESCE(total_deposited,0) INTO v_deposited
    FROM public.casino_wallets WHERE user_id = p_referee_id AND currency='USDT';
  IF COALESCE(v_deposited,0) < 10 THEN
    RETURN json_build_object('success', false, 'message', 'Deposit threshold not met', 'deposited', v_deposited);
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
    'referrer_bonus', v.referrer_bonus,
    'referee_bonus', v.referee_bonus);
END $$;
