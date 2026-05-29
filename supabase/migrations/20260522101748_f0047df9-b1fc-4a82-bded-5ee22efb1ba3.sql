
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='game_sessions' AND policyname='restrict select to completed only') THEN
    CREATE POLICY "restrict select to completed only"
      ON public.game_sessions AS RESTRICTIVE FOR SELECT
      TO anon, authenticated
      USING (status = 'completed');
  END IF;
END $$;
