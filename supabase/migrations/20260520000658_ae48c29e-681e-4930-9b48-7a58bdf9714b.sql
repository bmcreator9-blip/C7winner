
CREATE OR REPLACE FUNCTION public.get_monthly_leaderboard()
RETURNS TABLE(rank bigint, user_id uuid, display_name text, avatar_url text, total_wagered numeric, total_profit numeric, bet_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH agg AS (
    SELECT b.user_id,
           COALESCE(SUM(b.bet_amount),0)::numeric AS total_wagered,
           COALESCE(SUM(b.profit),0)::numeric    AS total_profit,
           COUNT(*)::bigint                       AS bet_count
    FROM public.casino_bets b
    WHERE b.created_at >= date_trunc('month', now() AT TIME ZONE 'UTC')
    GROUP BY b.user_id
  )
  SELECT ROW_NUMBER() OVER (ORDER BY a.total_wagered DESC) AS rank,
         a.user_id,
         COALESCE(p.full_name, 'Player') AS display_name,
         p.avatar_url,
         a.total_wagered, a.total_profit, a.bet_count
  FROM agg a
  LEFT JOIN public.profiles p ON p.id = a.user_id
  ORDER BY a.total_wagered DESC
  LIMIT 20;
$$;

CREATE OR REPLACE FUNCTION public.get_my_leaderboard_rank(_scope text DEFAULT 'weekly')
RETURNS TABLE(rank bigint, total_wagered numeric, total_profit numeric, bet_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _from timestamptz;
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN RETURN; END IF;
  IF _scope = 'monthly' THEN
    _from := date_trunc('month', now() AT TIME ZONE 'UTC');
  ELSE
    _from := date_trunc('week', now() AT TIME ZONE 'UTC');
  END IF;
  RETURN QUERY
  WITH agg AS (
    SELECT b.user_id,
           COALESCE(SUM(b.bet_amount),0)::numeric AS total_wagered,
           COALESCE(SUM(b.profit),0)::numeric    AS total_profit,
           COUNT(*)::bigint                       AS bet_count
    FROM public.casino_bets b
    WHERE b.created_at >= _from
    GROUP BY b.user_id
  ), ranked AS (
    SELECT a.*, ROW_NUMBER() OVER (ORDER BY a.total_wagered DESC) AS rnk
    FROM agg a
  )
  SELECT r.rnk AS rank, r.total_wagered, r.total_profit, r.bet_count
  FROM ranked r WHERE r.user_id = _uid;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_monthly_leaderboard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_monthly_leaderboard() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_my_leaderboard_rank(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_leaderboard_rank(text) TO authenticated;
