
-- Fix search_path on validation functions
ALTER FUNCTION public.validate_casino_wallet_balance() SET search_path = public;
ALTER FUNCTION public.validate_game_session() SET search_path = public;

-- The crash_bets "Anyone can view" is intentional for leaderboard (SELECT only, not INSERT/UPDATE/DELETE)
-- No changes needed there as it's a SELECT policy
