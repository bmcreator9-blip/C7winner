-- Remove game_sessions from realtime publication (prevents server_seed leak via realtime broadcast)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='game_sessions') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime DROP TABLE public.game_sessions';
  END IF;
END $$;

-- Add configurable INR->USDT rate column for CCAvenue conversions
ALTER TABLE public.admin_casino_config
  ADD COLUMN IF NOT EXISTS inr_usdt_rate numeric NOT NULL DEFAULT 86;