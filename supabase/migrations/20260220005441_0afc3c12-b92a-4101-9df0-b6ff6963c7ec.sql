CREATE OR REPLACE FUNCTION public.get_casino_stats()
 RETURNS TABLE(total_bets bigint, total_wagered numeric, biggest_win numeric, active_players bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    (SELECT COUNT(*) FROM public.casino_bets)::bigint,
    COALESCE((SELECT SUM(cw.total_wagered) FROM public.casino_wallets cw), 0),
    COALESCE((SELECT MAX(cb.payout) FROM public.casino_bets cb WHERE cb.is_win = true), 0),
    (SELECT COUNT(DISTINCT cb2.user_id) FROM public.casino_bets cb2 
     WHERE cb2.created_at > now() - interval '24 hours')::bigint;
END;
$function$;