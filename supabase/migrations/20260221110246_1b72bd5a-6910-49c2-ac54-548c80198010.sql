
-- =============================================
-- FIX 1: jackpot_wins - Create anonymized view, restrict direct access
-- =============================================

-- Create anonymized public view (security_invoker so RLS on base table applies to view queries,
-- but we grant broad access via a simple function wrapper below)
CREATE OR REPLACE VIEW public.jackpot_wins_public AS
SELECT
  id,
  SUBSTRING(user_id::text, 1, 8) || '...' AS anonymous_id,
  tier,
  amount,
  game_type,
  created_at
FROM public.jackpot_wins;

-- Drop the old public policy
DROP POLICY IF EXISTS "Anyone can view jackpot wins" ON public.jackpot_wins;

-- Users can only view their own wins
CREATE POLICY "Users view own jackpot wins"
  ON public.jackpot_wins FOR SELECT
  USING (auth.uid() = user_id);

-- Admins can view all
CREATE POLICY "Admins view all jackpot wins"
  ON public.jackpot_wins FOR SELECT
  USING (public.has_role(auth.uid(), 'admin'));

-- =============================================
-- FIX 2: jackpots - Add missing write policies
-- =============================================

-- Block direct updates (only via SECURITY DEFINER increment_jackpots or admin)
CREATE POLICY "Admins can update jackpots"
  ON public.jackpots FOR UPDATE
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Only admins can insert new jackpot tiers
CREATE POLICY "Admins can insert jackpots"
  ON public.jackpots FOR INSERT
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Only admins can delete jackpot tiers
CREATE POLICY "Admins can delete jackpots"
  ON public.jackpots FOR DELETE
  USING (public.has_role(auth.uid(), 'admin'));
