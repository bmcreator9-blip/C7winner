
-- 1. Update qualify_referral to return ids
CREATE OR REPLACE FUNCTION public.qualify_referral(p_referee_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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

  RETURN json_build_object(
    'success', true,
    'referrer_id', v.referrer_id,
    'referee_id', v.referee_id,
    'referrer_bonus', v.referrer_bonus,
    'referee_bonus', v.referee_bonus);
END $function$;

-- 2. Create upi_deposits table
CREATE TABLE IF NOT EXISTS public.upi_deposits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  user_upi_id TEXT NOT NULL,
  amount_inr NUMERIC NOT NULL CHECK (amount_inr > 0),
  amount_usdt NUMERIC,
  utr_reference TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  review_note TEXT,
  reviewed_by UUID,
  reviewed_at TIMESTAMPTZ,
  credited_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_upi_deposits_user ON public.upi_deposits(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_upi_deposits_status ON public.upi_deposits(status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_upi_deposits_utr ON public.upi_deposits(utr_reference);

ALTER TABLE public.upi_deposits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view own upi deposits" ON public.upi_deposits
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "Users create own upi deposits" ON public.upi_deposits
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND status = 'pending');

CREATE POLICY "Admins view all upi deposits" ON public.upi_deposits
  FOR SELECT TO authenticated USING (has_role(auth.uid(),'admin'::app_role));

CREATE POLICY "Admins manage upi deposits" ON public.upi_deposits
  FOR UPDATE TO authenticated
  USING (has_role(auth.uid(),'admin'::app_role))
  WITH CHECK (has_role(auth.uid(),'admin'::app_role));

CREATE TRIGGER update_upi_deposits_updated_at
  BEFORE UPDATE ON public.upi_deposits
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 3. Admin RPC to approve/reject and credit
CREATE OR REPLACE FUNCTION public.admin_credit_upi_deposit(
  p_deposit_id UUID,
  p_action TEXT,            -- 'approve' or 'reject'
  p_usdt_amount NUMERIC DEFAULT NULL,
  p_note TEXT DEFAULT NULL
) RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v public.upi_deposits%ROWTYPE;
  v_amount NUMERIC;
BEGIN
  IF NOT has_role(auth.uid(),'admin'::app_role) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT * INTO v FROM public.upi_deposits WHERE id = p_deposit_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Deposit not found'; END IF;
  IF v.status <> 'pending' THEN
    RETURN json_build_object('success', false, 'message', 'Already processed', 'status', v.status);
  END IF;

  IF p_action = 'reject' THEN
    UPDATE public.upi_deposits
       SET status='rejected', review_note=p_note, reviewed_by=auth.uid(), reviewed_at=now()
     WHERE id = p_deposit_id;
    RETURN json_build_object('success', true, 'status', 'rejected');
  ELSIF p_action = 'approve' THEN
    v_amount := COALESCE(p_usdt_amount, ROUND((v.amount_inr / 83.0)::numeric, 2));
    PERFORM public.update_casino_balance(
      v.user_id, v_amount, 'deposit', v.id,
      format('UPI deposit INR %s (UTR %s)', v.amount_inr, v.utr_reference));
    UPDATE public.upi_deposits
       SET status='credited', amount_usdt=v_amount, review_note=p_note,
           reviewed_by=auth.uid(), reviewed_at=now(), credited_at=now()
     WHERE id = p_deposit_id;
    RETURN json_build_object('success', true, 'status', 'credited',
                             'amount_usdt', v_amount, 'user_id', v.user_id);
  ELSE
    RAISE EXCEPTION 'Invalid action';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.admin_credit_upi_deposit(UUID,TEXT,NUMERIC,TEXT) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_credit_upi_deposit(UUID,TEXT,NUMERIC,TEXT) TO authenticated;

-- 4. Add platform UPI ID to casino config (admin configurable)
ALTER TABLE public.admin_casino_config ADD COLUMN IF NOT EXISTS platform_upi_id TEXT DEFAULT '';
