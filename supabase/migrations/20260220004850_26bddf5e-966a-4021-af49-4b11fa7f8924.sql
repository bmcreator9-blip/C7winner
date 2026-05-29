
-- Create a function to return leaderboard data (top players by total winnings)
-- This function returns anonymized data - only showing display name and stats
CREATE OR REPLACE FUNCTION public.get_leaderboard(p_limit integer DEFAULT 50)
RETURNS TABLE(
  rank bigint,
  display_name text,
  avatar_url text,
  total_won numeric,
  total_wagered numeric,
  total_bets bigint,
  win_rate numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN QUERY
  SELECT
    ROW_NUMBER() OVER (ORDER BY cw.total_won DESC NULLS LAST) as rank,
    COALESCE(
      LEFT(p.full_name, 1) || '***' || RIGHT(p.full_name, 1),
      LEFT(p.email, 2) || '***'
    ) as display_name,
    p.avatar_url,
    COALESCE(cw.total_won, 0) as total_won,
    COALESCE(cw.total_wagered, 0) as total_wagered,
    (SELECT COUNT(*) FROM public.casino_bets cb WHERE cb.user_id = cw.user_id) as total_bets,
    CASE 
      WHEN (SELECT COUNT(*) FROM public.casino_bets cb WHERE cb.user_id = cw.user_id) > 0
      THEN ROUND(
        (SELECT COUNT(*)::numeric FROM public.casino_bets cb WHERE cb.user_id = cw.user_id AND cb.is_win = true) /
        (SELECT COUNT(*)::numeric FROM public.casino_bets cb WHERE cb.user_id = cw.user_id) * 100, 1
      )
      ELSE 0
    END as win_rate
  FROM public.casino_wallets cw
  LEFT JOIN public.profiles p ON p.id = cw.user_id
  WHERE cw.total_won > 0
  ORDER BY cw.total_won DESC NULLS LAST
  LIMIT LEAST(p_limit, 100);
END;
$$;
