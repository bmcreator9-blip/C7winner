DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'casino_transactions'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.casino_transactions;
  END IF;
END $$;