
CREATE OR REPLACE FUNCTION public.update_casino_balance(p_user_id uuid, p_amount numeric, p_type text, p_reference_id uuid DEFAULT NULL::uuid, p_description text DEFAULT NULL::text)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      total_won = CASE WHEN p_type = 'win' THEN total_won + p_amount ELSE total_won END,
      total_deposited = CASE WHEN p_type = 'deposit' THEN COALESCE(total_deposited,0) + p_amount ELSE total_deposited END
  WHERE user_id = p_user_id AND currency = 'USDT';

  INSERT INTO public.casino_transactions (user_id, type, amount, currency, reference_id, balance_before, balance_after, description)
  VALUES (p_user_id, p_type, p_amount, 'USDT', p_reference_id, v_balance_before, v_balance_after, p_description);

  RETURN v_balance_after;
END;
$function$;

-- Backfill total_deposited from historical deposit transactions where it's lagging
UPDATE public.casino_wallets cw
SET total_deposited = sub.total
FROM (
  SELECT user_id, SUM(amount) AS total
  FROM public.casino_transactions
  WHERE type = 'deposit' AND amount > 0
  GROUP BY user_id
) sub
WHERE cw.user_id = sub.user_id
  AND cw.currency = 'USDT'
  AND COALESCE(cw.total_deposited,0) < sub.total;
