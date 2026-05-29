
-- Drop the security_invoker view since it won't work for public feed
DROP VIEW IF EXISTS public.jackpot_wins_public;

-- Create a SECURITY DEFINER function that returns anonymized jackpot wins
-- This bypasses RLS safely while only exposing anonymized data
CREATE OR REPLACE FUNCTION public.get_recent_jackpot_wins(p_limit integer DEFAULT 10)
RETURNS TABLE(
  id uuid,
  anonymous_id text,
  tier text,
  amount numeric,
  game_type text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF p_limit < 1 OR p_limit > 50 THEN
    p_limit := 10;
  END IF;
  
  RETURN QUERY
  SELECT
    jw.id,
    SUBSTRING(jw.user_id::text, 1, 8) || '...' AS anonymous_id,
    jw.tier,
    jw.amount,
    jw.game_type,
    jw.created_at
  FROM public.jackpot_wins jw
  ORDER BY jw.created_at DESC
  LIMIT p_limit;
END;
$$;
