-- 3. geo_settings: allow authenticated users to read geo rules (no sensitive data)
CREATE POLICY "Authenticated can read geo settings"
ON public.geo_settings
FOR SELECT
TO authenticated
USING (true);

-- 4. wallet_withdrawals: drop contradictory restrictive deny, keep owner-scoped INSERT
DROP POLICY IF EXISTS "deny client wallet_withdrawals insert" ON public.wallet_withdrawals;

CREATE POLICY "Users can create own withdrawals"
ON public.wallet_withdrawals
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);