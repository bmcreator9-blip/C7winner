
-- FIX 1: Crash rounds — only admins can read directly, public uses get_crash_rounds_safe RPC
DROP POLICY IF EXISTS "Anyone can view crashed rounds only" ON public.crash_rounds;
DROP POLICY IF EXISTS "Only admins can read crash_rounds directly" ON public.crash_rounds;

CREATE POLICY "Only admins can read crash_rounds directly"
  ON public.crash_rounds
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

-- FIX 2: Fair seeds — restrict UPDATE to client_seed only via trigger
DROP POLICY IF EXISTS "Users update own client seed" ON public.fair_seeds;
DROP POLICY IF EXISTS "Users can update own active seeds" ON public.fair_seeds;
DROP POLICY IF EXISTS "Users can only update client_seed on own seeds" ON public.fair_seeds;

CREATE POLICY "Users can update own active seeds"
  ON public.fair_seeds
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id AND is_active = true)
  WITH CHECK (auth.uid() = user_id);

DROP TRIGGER IF EXISTS enforce_fair_seed_columns ON public.fair_seeds;

CREATE OR REPLACE FUNCTION public.enforce_fair_seed_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.server_seed IS DISTINCT FROM OLD.server_seed THEN
    RAISE EXCEPTION 'Cannot modify server_seed';
  END IF;
  IF NEW.server_seed_hash IS DISTINCT FROM OLD.server_seed_hash THEN
    RAISE EXCEPTION 'Cannot modify server_seed_hash';
  END IF;
  IF NEW.nonce IS DISTINCT FROM OLD.nonce THEN
    RAISE EXCEPTION 'Cannot modify nonce';
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    RAISE EXCEPTION 'Cannot modify is_active';
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Cannot modify user_id';
  END IF;
  IF NEW.revealed_at IS DISTINCT FROM OLD.revealed_at THEN
    RAISE EXCEPTION 'Cannot modify revealed_at';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER enforce_fair_seed_columns
BEFORE UPDATE ON public.fair_seeds
FOR EACH ROW EXECUTE FUNCTION public.enforce_fair_seed_update();

-- FIX 3: Realtime channel authorization
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can only access own realtime channels"
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.topic() LIKE '%' || auth.uid()::text || '%'
    OR realtime.topic() IN ('public:jackpots', 'public:crash_rounds')
  );
