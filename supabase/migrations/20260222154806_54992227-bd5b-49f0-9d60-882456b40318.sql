
-- Global casino admin configuration table
CREATE TABLE public.admin_casino_config (
  id text PRIMARY KEY DEFAULT 'default',
  house_edge_crash numeric NOT NULL DEFAULT 4.0,
  house_edge_mines numeric NOT NULL DEFAULT 3.0,
  house_edge_plinko numeric NOT NULL DEFAULT 3.5,
  house_edge_dice numeric NOT NULL DEFAULT 2.0,
  house_edge_coinflip numeric NOT NULL DEFAULT 2.0,
  house_edge_limbo numeric NOT NULL DEFAULT 3.0,
  house_edge_wheel numeric NOT NULL DEFAULT 4.0,
  house_edge_keno numeric NOT NULL DEFAULT 5.0,
  house_edge_hilo numeric NOT NULL DEFAULT 3.0,
  min_bet numeric NOT NULL DEFAULT 0.10,
  max_bet numeric NOT NULL DEFAULT 10000,
  withdrawal_fee numeric NOT NULL DEFAULT 1.0,
  min_withdrawal numeric NOT NULL DEFAULT 10,
  max_withdrawal numeric NOT NULL DEFAULT 50000,
  auto_approve_threshold numeric NOT NULL DEFAULT 100,
  game_enabled_crash boolean NOT NULL DEFAULT true,
  game_enabled_mines boolean NOT NULL DEFAULT true,
  game_enabled_plinko boolean NOT NULL DEFAULT true,
  game_enabled_dice boolean NOT NULL DEFAULT true,
  game_enabled_coinflip boolean NOT NULL DEFAULT true,
  game_enabled_limbo boolean NOT NULL DEFAULT true,
  game_enabled_wheel boolean NOT NULL DEFAULT true,
  game_enabled_keno boolean NOT NULL DEFAULT true,
  game_enabled_hilo boolean NOT NULL DEFAULT true,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_by uuid
);

ALTER TABLE public.admin_casino_config ENABLE ROW LEVEL SECURITY;

-- Anyone can read config (needed for game logic)
CREATE POLICY "Anyone can read casino config"
ON public.admin_casino_config FOR SELECT
USING (true);

-- Only admins can update
CREATE POLICY "Admins can update casino config"
ON public.admin_casino_config FOR UPDATE
USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can insert casino config"
ON public.admin_casino_config FOR INSERT
WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Seed default row
INSERT INTO public.admin_casino_config (id) VALUES ('default');
