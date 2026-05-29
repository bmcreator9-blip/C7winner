
-- Tighten trading_positions UPDATE: only stop_loss/take_profit on own open positions
DROP POLICY IF EXISTS "Users can update their own positions" ON public.trading_positions;

CREATE POLICY "Users can update SL/TP on own open positions"
ON public.trading_positions
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id AND status = 'open')
WITH CHECK (auth.uid() = user_id AND status = 'open');

-- Restrictive policy: prevent users from changing settlement-critical columns
CREATE OR REPLACE FUNCTION public.tg_trading_positions_block_settlement_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow service role / admins to update anything
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.closed_price IS DISTINCT FROM OLD.closed_price
     OR NEW.realized_pnl IS DISTINCT FROM OLD.realized_pnl
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.liquidation_price IS DISTINCT FROM OLD.liquidation_price
     OR NEW.closed_at IS DISTINCT FROM OLD.closed_at
     OR NEW.entry_price IS DISTINCT FROM OLD.entry_price
     OR NEW.size IS DISTINCT FROM OLD.size
     OR NEW.leverage IS DISTINCT FROM OLD.leverage
     OR NEW.margin IS DISTINCT FROM OLD.margin
     OR NEW.position_type IS DISTINCT FROM OLD.position_type
     OR NEW.symbol IS DISTINCT FROM OLD.symbol
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
  THEN
    RAISE EXCEPTION 'Only stop_loss and take_profit can be modified by users';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_trading_positions_block_settlement ON public.trading_positions;
CREATE TRIGGER trg_trading_positions_block_settlement
BEFORE UPDATE ON public.trading_positions
FOR EACH ROW
EXECUTE FUNCTION public.tg_trading_positions_block_settlement_updates();

-- Phone OTP codes: explicit RESTRICTIVE deny for anon and authenticated
DROP POLICY IF EXISTS "Service role only inserts OTP" ON public.phone_otp_codes;
DROP POLICY IF EXISTS "Service role only for read/update" ON public.phone_otp_codes;
DROP POLICY IF EXISTS "Service role only for update" ON public.phone_otp_codes;

CREATE POLICY "deny all otp insert"
ON public.phone_otp_codes AS RESTRICTIVE
FOR INSERT TO anon, authenticated
WITH CHECK (false);

CREATE POLICY "deny all otp select"
ON public.phone_otp_codes AS RESTRICTIVE
FOR SELECT TO anon, authenticated
USING (false);

CREATE POLICY "deny all otp update"
ON public.phone_otp_codes AS RESTRICTIVE
FOR UPDATE TO anon, authenticated
USING (false) WITH CHECK (false);

CREATE POLICY "deny all otp delete"
ON public.phone_otp_codes AS RESTRICTIVE
FOR DELETE TO anon, authenticated
USING (false);
