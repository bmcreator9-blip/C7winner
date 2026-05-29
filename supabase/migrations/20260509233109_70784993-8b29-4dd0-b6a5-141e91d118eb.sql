-- Add crash_rounds to realtime publication
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'crash_rounds' AND schemaname = 'public'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.crash_rounds;
  END IF;
END $$;

-- Ensure REPLICA IDENTITY FULL so realtime payloads include full row data
ALTER TABLE public.crash_rounds REPLICA IDENTITY FULL;