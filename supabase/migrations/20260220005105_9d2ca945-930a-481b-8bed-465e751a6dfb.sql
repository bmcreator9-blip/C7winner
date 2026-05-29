
-- Public function to return platform-wide casino stats (no auth required)
CREATE OR REPLACE FUNCTION public.get_casino_stats()
RETURNS TABLE(
  total_bets bigint,
  total_wagered numeric,
  biggest_win numeric,
  active_players bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN QUERY
  SELECT
    (SELECT COUNT(*) FROM public.casino_bets)::bigint as total_bets,
    COALESCE((SELECT SUM(total_wagered) FROM public.casino_wallets), 0) as total_wagered,
    COALESCE((SELECT MAX(payout) FROM public.casino_bets WHERE is_win = true), 0) as biggest_win,
    (SELECT COUNT(DISTINCT user_id) FROM public.casino_bets 
     WHERE created_at > now() - interval '24 hours')::bigint as active_players;
END;
$$;
