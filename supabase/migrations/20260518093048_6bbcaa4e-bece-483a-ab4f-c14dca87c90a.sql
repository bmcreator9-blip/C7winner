DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT n.nspname AS s, p.proname AS f, pg_get_function_identity_arguments(p.oid) AS a
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef = true
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %I.%I(%s) FROM PUBLIC, anon;', r.s, r.f, r.a);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.%I(%s) TO authenticated, service_role;', r.s, r.f, r.a);
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.get_casino_stats()                  TO anon;
GRANT EXECUTE ON FUNCTION public.get_recent_jackpot_wins(integer)    TO anon;
GRANT EXECUTE ON FUNCTION public.get_weekly_leaderboard()            TO anon;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(integer)            TO anon;
GRANT EXECUTE ON FUNCTION public.get_crash_rounds_safe(integer)      TO anon;
GRANT EXECUTE ON FUNCTION public.get_public_fees()                   TO anon;
GRANT EXECUTE ON FUNCTION public.get_public_casino_config()          TO anon;
GRANT EXECUTE ON FUNCTION public.get_platform_deposit_addresses()    TO anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, app_role)            TO anon;
