-- Fix fair_seeds: restrict revealed seed reads to owner only
DROP POLICY IF EXISTS "Users view own revealed fair seeds" ON public.fair_seeds;
CREATE POLICY "Users view own revealed fair seeds"
ON public.fair_seeds
FOR SELECT
TO authenticated
USING (user_id = auth.uid() AND is_active = false);

-- Lock down crash_bets writes from clients
CREATE POLICY "Block direct client inserts on crash_bets"
ON public.crash_bets AS RESTRICTIVE
FOR INSERT TO anon, authenticated WITH CHECK (false);

CREATE POLICY "Block direct client updates on crash_bets"
ON public.crash_bets AS RESTRICTIVE
FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "Block direct client deletes on crash_bets"
ON public.crash_bets AS RESTRICTIVE
FOR DELETE TO anon, authenticated USING (false);

-- idempotency_keys: deny all client access (service-role only)
CREATE POLICY "deny all client access idempotency_keys"
ON public.idempotency_keys AS RESTRICTIVE
FOR ALL TO anon, authenticated
USING (false) WITH CHECK (false);

-- chat_messages: prevent username spoofing
DROP POLICY IF EXISTS "Users post own chat" ON public.chat_messages;
CREATE POLICY "Users post own chat"
ON public.chat_messages
FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND username = COALESCE(
    (SELECT display_name FROM public.profiles WHERE id = auth.uid()),
    (SELECT full_name FROM public.profiles WHERE id = auth.uid()),
    (SELECT email FROM public.profiles WHERE id = auth.uid())
  )
);

-- upi_deposits: block client deletes/updates
CREATE POLICY "Block direct client deletes on upi_deposits"
ON public.upi_deposits AS RESTRICTIVE
FOR DELETE TO anon, authenticated USING (false);

CREATE POLICY "Block direct client updates on upi_deposits"
ON public.upi_deposits AS RESTRICTIVE
FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);