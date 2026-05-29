
-- 1. Restrict game_sessions: users can only see server_seed_hash, not server_seed, for active sessions
-- We do this by replacing the user SELECT policy with one that excludes active sessions' server_seed
-- Unfortunately RLS can't restrict columns, so we create a secure view and restrict direct access

-- Drop existing user policy on game_sessions
DROP POLICY IF EXISTS "Users view own game sessions" ON public.game_sessions;

-- Create a new policy that only shows completed sessions to users
CREATE POLICY "Users view own completed game sessions"
  ON public.game_sessions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id AND status = 'completed');

-- Create a policy for users to see their own active sessions (needed for mines/hilo)
-- But we need a secure function that masks the server_seed
CREATE OR REPLACE FUNCTION public.get_active_game_session(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_result jsonb;
BEGIN
  SELECT jsonb_build_object(
    'id', gs.id,
    'game_type', gs.game_type,
    'status', gs.status,
    'bet_amount', gs.bet_amount,
    'server_seed_hash', gs.server_seed_hash,
    'client_seed', gs.client_seed,
    'nonce', gs.nonce,
    'multiplier', gs.multiplier,
    'payout', gs.payout,
    'profit', gs.profit,
    'game_data', gs.game_data,
    'created_at', gs.created_at,
    'completed_at', gs.completed_at
  ) INTO v_result
  FROM public.game_sessions gs
  WHERE gs.id = p_session_id
    AND gs.user_id = auth.uid()
    AND gs.status = 'active';
    
  RETURN v_result;
END;
$$;

-- 2. Restrict fair_seeds: users should NOT see server_seed for active seeds
DROP POLICY IF EXISTS "Users view own fair seeds" ON public.fair_seeds;

-- Only show revealed (inactive) seeds with server_seed visible
CREATE POLICY "Users view own revealed fair seeds"
  ON public.fair_seeds
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() AND is_active = false);

-- Create secure function to get active seed hash (without exposing server_seed)
CREATE OR REPLACE FUNCTION public.get_active_seed_info(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF p_user_id != auth.uid() THEN
    RETURN NULL;
  END IF;
  
  SELECT jsonb_build_object(
    'id', fs.id,
    'server_seed_hash', fs.server_seed_hash,
    'client_seed', fs.client_seed,
    'nonce', fs.nonce,
    'created_at', fs.created_at
  ) INTO v_result
  FROM public.fair_seeds fs
  WHERE fs.user_id = p_user_id
    AND fs.is_active = true
  LIMIT 1;
    
  RETURN v_result;
END;
$$;

-- 3. Restrict crash_bets: don't expose user_id publicly
DROP POLICY IF EXISTS "Anyone can view crash bets" ON public.crash_bets;

CREATE POLICY "Users view own crash bets"
  ON public.crash_bets
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Admins view all crash bets"
  ON public.crash_bets
  FOR SELECT
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role));

-- 4. Add rate limiting check function for place-bet (10 bets/minute)
CREATE OR REPLACE FUNCTION public.check_bet_rate_limit(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM public.casino_bets
  WHERE user_id = p_user_id
    AND created_at > now() - interval '1 minute';
  
  RETURN v_count < 10;
END;
$$;
