-- 1) Lock down geo_settings: remove permissive authenticated SELECT
DROP POLICY IF EXISTS "Authenticated can read geo settings" ON public.geo_settings;

-- 2) Block direct client inserts on wallet_withdrawals (must go via RPC / service role)
DROP POLICY IF EXISTS "wallet_withdrawals_no_direct_insert" ON public.wallet_withdrawals;
CREATE POLICY "wallet_withdrawals_no_direct_insert"
ON public.wallet_withdrawals
AS RESTRICTIVE
FOR INSERT
TO authenticated
WITH CHECK (false);

-- 3) Validate chat_messages.username on insert (length + must match profile)
CREATE OR REPLACE FUNCTION public.tg_validate_chat_username()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_full_name text;
  v_email text;
  v_expected text;
BEGIN
  IF NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Cannot post as another user';
  END IF;
  IF NEW.username IS NULL OR length(trim(NEW.username)) = 0 OR length(NEW.username) > 30 THEN
    RAISE EXCEPTION 'Invalid username length';
  END IF;
  SELECT full_name, email INTO v_full_name, v_email
  FROM public.profiles WHERE id = NEW.user_id;
  v_expected := COALESCE(NULLIF(trim(v_full_name), ''), split_part(COALESCE(v_email,''), '@', 1));
  IF v_expected IS NOT NULL AND v_expected <> '' AND lower(NEW.username) <> lower(v_expected) THEN
    -- Force authoritative username; ignore client-supplied value
    NEW.username := v_expected;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_chat_username ON public.chat_messages;
CREATE TRIGGER validate_chat_username
BEFORE INSERT ON public.chat_messages
FOR EACH ROW EXECUTE FUNCTION public.tg_validate_chat_username();