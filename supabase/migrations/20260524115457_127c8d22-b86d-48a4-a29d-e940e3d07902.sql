
-- Guard 1: server_seed immutability after insert
CREATE OR REPLACE FUNCTION public.crash_rounds_guard_seed_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.server_seed IS DISTINCT FROM OLD.server_seed THEN
    RAISE EXCEPTION 'immutability_breach: server_seed is locked once round is created (round_id=%)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.server_seed_hash IS DISTINCT FROM OLD.server_seed_hash THEN
    RAISE EXCEPTION 'immutability_breach: server_seed_hash is locked once round is created (round_id=%)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  -- Status is one-way: waiting -> running -> completed (no rollback)
  IF OLD.status = 'completed' AND NEW.status <> 'completed' THEN
    RAISE EXCEPTION 'immutability_breach: completed rounds cannot be reopened (round_id=%)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crash_rounds_seed_immutable ON public.crash_rounds;
CREATE TRIGGER trg_crash_rounds_seed_immutable
BEFORE UPDATE ON public.crash_rounds
FOR EACH ROW
EXECUTE FUNCTION public.crash_rounds_guard_seed_immutable();

-- Guard 2: sha256(server_seed) must equal server_seed_hash on completion
CREATE OR REPLACE FUNCTION public.crash_rounds_verify_seed_hash()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  computed TEXT;
BEGIN
  IF OLD.status <> 'completed' AND NEW.status = 'completed' THEN
    computed := encode(extensions.digest(NEW.server_seed, 'sha256'), 'hex');
    IF computed <> COALESCE(NEW.server_seed_hash, '') THEN
      RAISE EXCEPTION 'seed_mismatch_on_completion: sha256(server_seed) != server_seed_hash (round_id=%)', NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crash_rounds_verify_hash ON public.crash_rounds;
CREATE TRIGGER trg_crash_rounds_verify_hash
BEFORE UPDATE ON public.crash_rounds
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.crash_rounds_verify_seed_hash();
