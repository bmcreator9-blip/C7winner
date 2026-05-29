ALTER TABLE public.casino_transactions REPLICA IDENTITY FULL;
ALTER TABLE public.game_sessions REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE public.casino_transactions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.game_sessions;