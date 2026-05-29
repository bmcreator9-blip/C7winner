-- Set REPLICA IDENTITY FULL so UPDATE/DELETE events include full row data for Realtime
ALTER TABLE public.casino_wallets REPLICA IDENTITY FULL;
ALTER TABLE public.casino_bets REPLICA IDENTITY FULL;
ALTER TABLE public.jackpots REPLICA IDENTITY FULL;
ALTER TABLE public.jackpot_wins REPLICA IDENTITY FULL;
ALTER TABLE public.game_sessions REPLICA IDENTITY FULL;
ALTER TABLE public.crash_rounds REPLICA IDENTITY FULL;
ALTER TABLE public.crash_bets REPLICA IDENTITY FULL;

-- Add tables to the supabase_realtime publication (idempotent guards)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='casino_wallets') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.casino_wallets';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='jackpot_wins') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.jackpot_wins';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='game_sessions') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.game_sessions';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='crash_rounds') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.crash_rounds';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='crash_bets') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.crash_bets';
  END IF;
END $$;