
-- Restrict admin_casino_config to admins only
DROP POLICY IF EXISTS "Authenticated users can read casino config" ON public.admin_casino_config;

CREATE POLICY "Only admins can read casino config"
  ON public.admin_casino_config
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

-- Create a public view for non-sensitive config fields needed by the frontend
CREATE OR REPLACE VIEW public.casino_public_config AS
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

-- Allow users to read their active seed's hash (not the actual server_seed) for provably fair
DROP POLICY IF EXISTS "Users view own revealed fair seeds" ON public.fair_seeds;

-- Users can view revealed (inactive) seeds fully
CREATE POLICY "Users view own revealed fair seeds"
  ON public.fair_seeds
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() AND is_active = false);

-- Users can view their active seed's hash only (via RPC get_active_seed_info which already masks it)
-- The existing get_active_seed_info RPC already handles this correctly.
