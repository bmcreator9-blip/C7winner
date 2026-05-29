
-- Recreate view with SECURITY INVOKER to fix linter warning
DROP VIEW IF EXISTS public.casino_public_config;

CREATE VIEW public.casino_public_config
WITH (security_invoker = true) AS
SELECT
  game_enabled_coinflip,
  game_enabled_crash,
  game_enabled_dice,
  game_enabled_hilo,
  game_enabled_keno,
  game_enabled_limbo,
  game_enabled_mines,
  game_enabled_plinko,
  game_enabled_wheel,
  min_bet,
  max_bet,
  maintenance_mode
FROM public.admin_casino_config
WHERE id = 'default';

GRANT SELECT ON public.casino_public_config TO authenticated;

-- Since the view now uses SECURITY INVOKER, authenticated users need a SELECT policy
-- on admin_casino_config that only exposes the non-sensitive columns.
-- However, since we can't do column-level RLS in Postgres, the view approach with
-- SECURITY DEFINER was the right pattern. Let's use a SECURITY DEFINER function instead.

-- Actually, let's keep the view simple: add back an authenticated SELECT policy
-- but limit what's exposed through the view only. The admin_casino_config itself
-- stays admin-only, and the view is SECURITY INVOKER reading through a function.

-- Better approach: use a SECURITY DEFINER function to expose public config
DROP VIEW IF EXISTS public.casino_public_config;

CREATE OR REPLACE FUNCTION public.get_public_casino_config()
RETURNS TABLE(
  game_enabled_coinflip boolean,
  game_enabled_crash boolean,
  game_enabled_dice boolean,
  game_enabled_hilo boolean,
  game_enabled_keno boolean,
  game_enabled_limbo boolean,
  game_enabled_mines boolean,
  game_enabled_plinko boolean,
  game_enabled_wheel boolean,
  min_bet numeric,
  max_bet numeric,
  maintenance_mode boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT
    game_enabled_coinflip,
    game_enabled_crash,
    game_enabled_dice,
    game_enabled_hilo,
    game_enabled_keno,
    game_enabled_limbo,
    game_enabled_mines,
    game_enabled_plinko,
    game_enabled_wheel,
    min_bet,
    max_bet,
    maintenance_mode
  FROM public.admin_casino_config
  WHERE id = 'default'
  LIMIT 1;
$$;
