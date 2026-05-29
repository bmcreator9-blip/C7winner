
DROP FUNCTION public.get_public_casino_config();
CREATE OR REPLACE FUNCTION public.get_public_casino_config()
RETURNS TABLE(
  game_enabled_coinflip boolean, game_enabled_crash boolean, game_enabled_dice boolean,
  game_enabled_hilo boolean, game_enabled_keno boolean, game_enabled_limbo boolean,
  game_enabled_mines boolean, game_enabled_plinko boolean, game_enabled_wheel boolean,
  min_bet numeric, max_bet numeric, maintenance_mode boolean,
  platform_upi_id text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT
    game_enabled_coinflip, game_enabled_crash, game_enabled_dice,
    game_enabled_hilo, game_enabled_keno, game_enabled_limbo,
    game_enabled_mines, game_enabled_plinko, game_enabled_wheel,
    min_bet, max_bet, maintenance_mode,
    COALESCE(platform_upi_id,'') AS platform_upi_id
  FROM public.admin_casino_config
  WHERE id = 'default'
  LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION public.get_public_casino_config() TO anon, authenticated;
