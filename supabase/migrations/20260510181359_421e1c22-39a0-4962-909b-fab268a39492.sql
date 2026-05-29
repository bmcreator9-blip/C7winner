
-- 1. Fix EXPOSED_SENSITIVE_DATA on game_sessions: hide active-session server_seed from admins.
DROP POLICY IF EXISTS "Admins view all game sessions" ON public.game_sessions;

CREATE POLICY "Admins view completed game sessions"
ON public.game_sessions
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'::app_role) AND status = 'completed');

-- Provide a safe RPC for admins that returns active sessions WITHOUT server_seed.
CREATE OR REPLACE FUNCTION public.admin_list_active_game_sessions(p_limit integer DEFAULT 50)
RETURNS TABLE(
  id uuid, user_id uuid, game_type text, status text, bet_amount numeric,
  server_seed_hash text, client_seed text, nonce integer,
  multiplier numeric, payout numeric, profit numeric,
  game_data jsonb, created_at timestamptz
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF p_limit < 1 OR p_limit > 500 THEN p_limit := 50; END IF;

  RETURN QUERY
  SELECT gs.id, gs.user_id, gs.game_type, gs.status, gs.bet_amount,
         gs.server_seed_hash, gs.client_seed, gs.nonce,
         gs.multiplier, gs.payout, gs.profit,
         gs.game_data, gs.created_at
  FROM public.game_sessions gs
  WHERE gs.status <> 'completed'
  ORDER BY gs.created_at DESC
  LIMIT p_limit;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_list_active_game_sessions(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_active_game_sessions(integer) TO authenticated;

-- 2. Fix MISSING_RLS_PROTECTION on crypto_withdrawals: block ALL direct client inserts.
DROP POLICY IF EXISTS "Users can create withdrawals" ON public.crypto_withdrawals;
DROP POLICY IF EXISTS "client withdrawals must be pending" ON public.crypto_withdrawals;

CREATE POLICY "Block direct client inserts on crypto_withdrawals"
ON public.crypto_withdrawals
AS RESTRICTIVE
FOR INSERT
TO anon, authenticated
WITH CHECK (false);

CREATE POLICY "Block direct client deletes on crypto_withdrawals"
ON public.crypto_withdrawals
AS RESTRICTIVE
FOR DELETE
TO anon, authenticated
USING (false);

-- 3. Fix MISSING_RLS_PROTECTION on casino_bets (force inserts/updates through RPCs).
CREATE POLICY "Block direct client inserts on casino_bets"
ON public.casino_bets
AS RESTRICTIVE
FOR INSERT
TO anon, authenticated
WITH CHECK (false);

CREATE POLICY "Block direct client updates on casino_bets"
ON public.casino_bets
AS RESTRICTIVE
FOR UPDATE
TO anon, authenticated
USING (false)
WITH CHECK (false);

CREATE POLICY "Block direct client deletes on casino_bets"
ON public.casino_bets
AS RESTRICTIVE
FOR DELETE
TO anon, authenticated
USING (false);

-- 4. Fix MISSING_RLS_PROTECTION on jackpot_wins.
CREATE POLICY "Block direct client inserts on jackpot_wins"
ON public.jackpot_wins
AS RESTRICTIVE
FOR INSERT
TO anon, authenticated
WITH CHECK (false);

CREATE POLICY "Block direct client updates on jackpot_wins"
ON public.jackpot_wins
AS RESTRICTIVE
FOR UPDATE
TO anon, authenticated
USING (false)
WITH CHECK (false);

CREATE POLICY "Block direct client deletes on jackpot_wins"
ON public.jackpot_wins
AS RESTRICTIVE
FOR DELETE
TO anon, authenticated
USING (false);
