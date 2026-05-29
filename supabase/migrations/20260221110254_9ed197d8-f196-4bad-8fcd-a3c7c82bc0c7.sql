
-- Fix: Recreate view with security_invoker to use querying user's permissions
DROP VIEW IF EXISTS public.jackpot_wins_public;

CREATE VIEW public.jackpot_wins_public
WITH (security_invoker = on) AS
SELECT
  id,
  SUBSTRING(user_id::text, 1, 8) || '...' AS anonymous_id,
  tier,
  amount,
  game_type,
  created_at
FROM public.jackpot_wins;
