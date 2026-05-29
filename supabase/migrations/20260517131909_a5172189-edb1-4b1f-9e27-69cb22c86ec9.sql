CREATE OR REPLACE FUNCTION public.get_weekly_leaderboard()
RETURNS TABLE(
  rank bigint,
  user_id uuid,
  display_name text,
  avatar_url text,
  total_wagered numeric,
  total_profit numeric,
  bet_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    ROW_NUMBER() OVER (ORDER BY SUM(b.bet_amount) DESC) AS rank,
    b.user_id,
    COALESCE(NULLIF(p.full_name, ''), 'Player ' || SUBSTRING(b.user_id::text, 1, 6)) AS display_name,
    p.avatar_url,
    SUM(b.bet_amount)::numeric AS total_wagered,
    SUM(COALESCE(b.profit, 0))::numeric AS total_profit,
    COUNT(*)::bigint AS bet_count
  FROM public.casino_bets b
  LEFT JOIN public.profiles p ON p.id = b.user_id
  WHERE b.created_at >= (now() - interval '7 days')
  GROUP BY b.user_id, p.full_name, p.avatar_url
  ORDER BY total_wagered DESC
  LIMIT 20;
$$;

GRANT EXECUTE ON FUNCTION public.get_weekly_leaderboard() TO authenticated, anon;

CREATE OR REPLACE FUNCTION public.get_user_vip_stats(_user_id uuid)
RETURNS TABLE(
  total_wagered numeric,
  total_bets bigint,
  total_profit numeric,
  member_since timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COALESCE(SUM(b.bet_amount), 0)::numeric AS total_wagered,
    COUNT(b.*)::bigint AS total_bets,
    COALESCE(SUM(b.profit), 0)::numeric AS total_profit,
    (SELECT created_at FROM public.profiles WHERE id = _user_id) AS member_since
  FROM public.casino_bets b
  WHERE b.user_id = _user_id;
$$;

GRANT EXECUTE ON FUNCTION public.get_user_vip_stats(uuid) TO authenticated;