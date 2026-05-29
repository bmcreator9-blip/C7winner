
-- Revoke EXECUTE from anon on SECURITY DEFINER functions that should only be callable by signed-in users
REVOKE EXECUTE ON FUNCTION public.update_client_seed(text) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.validate_admin_pin_session(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.casino_transfer_atomic(text, numeric) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.get_active_game_session(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.create_stake_with_validation(numeric, numeric, boolean) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.get_active_seed_info(uuid) FROM anon, public;

GRANT EXECUTE ON FUNCTION public.update_client_seed(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.validate_admin_pin_session(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.casino_transfer_atomic(text, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_active_game_session(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_stake_with_validation(numeric, numeric, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_active_seed_info(uuid) TO authenticated;

-- Public (anon-callable) read-only RPCs — keep accessible but ensure PUBLIC role only has EXECUTE explicitly
-- (these intentionally power public feeds: stats, leaderboard, jackpots, crash history, public casino config)
-- has_role is required by RLS policies evaluated for the authenticated role; keep grant.
