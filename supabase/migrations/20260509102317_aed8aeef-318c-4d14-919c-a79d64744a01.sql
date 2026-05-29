
-- 1. fair_seeds: revoke direct SELECT/UPDATE of server_seed column for active rows.
-- Drop existing UPDATE policy and replace with a column-restricted one via RPC.
-- Players can update only client_seed via SECURITY DEFINER RPC.
DROP POLICY IF EXISTS "Users can update own active seeds" ON public.fair_seeds;

CREATE OR REPLACE FUNCTION public.update_client_seed(p_new_seed text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_new_seed IS NULL OR length(p_new_seed) = 0 OR length(p_new_seed) > 200 THEN
    RAISE EXCEPTION 'Invalid client seed';
  END IF;
  UPDATE public.fair_seeds
  SET client_seed = p_new_seed
  WHERE user_id = auth.uid() AND is_active = true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.update_client_seed(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_client_seed(text) TO authenticated;

-- 2. user_roles: add RESTRICTIVE policies so any future permissive policy still requires admin.
CREATE POLICY "Restrict user_roles inserts to admins only"
ON public.user_roles AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Restrict user_roles deletes to admins only"
ON public.user_roles AS RESTRICTIVE FOR DELETE TO authenticated
USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Block user_roles updates"
ON public.user_roles AS RESTRICTIVE FOR UPDATE TO authenticated
USING (false);

-- 3. phone_otp_codes: tighten INSERT policy (service role bypasses RLS, the edge function uses it).
DROP POLICY IF EXISTS "Anyone can request OTP" ON public.phone_otp_codes;
CREATE POLICY "Service role only inserts OTP"
ON public.phone_otp_codes FOR INSERT TO public
WITH CHECK (false);

-- 4. Remove jackpot_wins from realtime publication (leaks user_id+amount).
ALTER PUBLICATION supabase_realtime DROP TABLE public.jackpot_wins;

-- 5. Admin PIN session validation table for server-side gate.
CREATE TABLE IF NOT EXISTS public.admin_pin_sessions (
  token uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '8 hours')
);
ALTER TABLE public.admin_pin_sessions ENABLE ROW LEVEL SECURITY;
-- No policies => deny by default. Only service role (edge functions) can read/write.

CREATE OR REPLACE FUNCTION public.validate_admin_pin_session(p_token uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_ok boolean;
BEGIN
  IF auth.uid() IS NULL OR p_token IS NULL THEN
    RETURN false;
  END IF;
  SELECT EXISTS(
    SELECT 1 FROM public.admin_pin_sessions
    WHERE token = p_token AND user_id = auth.uid() AND expires_at > now()
  ) INTO v_ok;
  RETURN v_ok;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.validate_admin_pin_session(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_admin_pin_session(uuid) TO authenticated;

-- 6. Phone-auth random secret store (per-user, replaces deterministic password derivation).
CREATE TABLE IF NOT EXISTS public.phone_auth_secrets (
  user_id uuid PRIMARY KEY,
  secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.phone_auth_secrets ENABLE ROW LEVEL SECURITY;
-- No policies => deny by default. Only service role can access.

-- 7. Revoke EXECUTE from anon/authenticated on sensitive SECURITY DEFINER functions.
-- Keep only the truly public ones executable.
REVOKE EXECUTE ON FUNCTION public.log_audit_event(uuid, text, jsonb, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(uuid, text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_bet_rate_limit(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_withdraw_rate_limit(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_hot_wallet_alerts() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_stake_with_validation(numeric, numeric, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_stake_with_validation(numeric, numeric, boolean) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_active_game_session(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_game_session(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_active_seed_info(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_seed_info(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.casino_transfer_atomic(text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.casino_transfer_atomic(text, numeric) TO authenticated;
