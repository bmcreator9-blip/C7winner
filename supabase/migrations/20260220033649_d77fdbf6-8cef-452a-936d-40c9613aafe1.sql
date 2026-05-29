
-- Jackpots table: one row per tier
CREATE TABLE public.jackpots (
  id text PRIMARY KEY,
  label text NOT NULL,
  amount numeric NOT NULL DEFAULT 0,
  contribution_rate numeric NOT NULL DEFAULT 0.005,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.jackpots ENABLE ROW LEVEL SECURITY;

-- Anyone can read jackpots (public display)
CREATE POLICY "Anyone can view jackpots"
  ON public.jackpots FOR SELECT
  USING (true);

-- Seed the three tiers
-- mega: 0.5% of each bet, major: 0.2%, minor: 0.1%
INSERT INTO public.jackpots (id, label, amount, contribution_rate) VALUES
  ('mega', 'MEGA JACKPOT', 124350.75, 0.005),
  ('major', 'MAJOR JACKPOT', 28712.30, 0.002),
  ('minor', 'MINOR JACKPOT', 4890.55, 0.001);

-- Function to increment jackpots from a bet amount (called by edge functions)
CREATE OR REPLACE FUNCTION public.increment_jackpots(p_bet_amount numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.jackpots
  SET amount = amount + (p_bet_amount * contribution_rate),
      updated_at = now();
END;
$$;
