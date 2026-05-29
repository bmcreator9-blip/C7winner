
-- Restrict active mines games from leaking mine_positions/server_seed
CREATE POLICY "restrict mines select to completed"
ON public.mines_games
AS RESTRICTIVE
FOR SELECT
TO authenticated
USING (status <> 'active');

-- Restrict active C7 cards games from leaking deck/opponent hands/server_seed
CREATE POLICY "restrict c7cards select to completed"
ON public.c7_cards_games
AS RESTRICTIVE
FOR SELECT
TO authenticated
USING (status = 'completed');

-- Remove sensitive financial tables from Realtime publication (per-user channels not enforced)
ALTER PUBLICATION supabase_realtime DROP TABLE public.casino_bets;
ALTER PUBLICATION supabase_realtime DROP TABLE public.casino_wallets;
ALTER PUBLICATION supabase_realtime DROP TABLE public.crash_bets;
ALTER PUBLICATION supabase_realtime DROP TABLE public.jackpot_wins;
