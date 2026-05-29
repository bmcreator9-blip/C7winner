
-- 1) crash_rounds: remove direct admin SELECT; force reads via get_crash_rounds_safe RPC (which masks server_seed for non-crashed rounds)
DROP POLICY IF EXISTS "Admins can view all crash rounds" ON public.crash_rounds;
DROP POLICY IF EXISTS "Only admins can read crash_rounds directly" ON public.crash_rounds;
-- No SELECT policies = no direct table reads from anon/authenticated. Service role and SECURITY DEFINER RPCs still work.

-- 2) wallet_withdrawals: block direct client INSERTs; all withdrawals must go through backend edge function / RPC
CREATE POLICY "deny client wallet_withdrawals insert"
  ON public.wallet_withdrawals
  AS RESTRICTIVE
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (false);
