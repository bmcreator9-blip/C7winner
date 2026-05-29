
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS telegram_chat_id text,
  ADD COLUMN IF NOT EXISTS telegram_notifications_enabled boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.telegram_link_tokens (
  token text PRIMARY KEY,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  used_at timestamptz
);

ALTER TABLE public.telegram_link_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all select tokens" ON public.telegram_link_tokens
  AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (false);
CREATE POLICY "deny all insert tokens" ON public.telegram_link_tokens
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny all update tokens" ON public.telegram_link_tokens
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny all delete tokens" ON public.telegram_link_tokens
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

CREATE OR REPLACE FUNCTION public.create_telegram_link_token()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_token text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  v_token := upper(substr(encode(gen_random_bytes(6),'hex'), 1, 8));
  DELETE FROM public.telegram_link_tokens
   WHERE user_id = auth.uid() AND used_at IS NULL;
  INSERT INTO public.telegram_link_tokens(token, user_id)
  VALUES (v_token, auth.uid());
  RETURN v_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.consume_telegram_link_token(p_token text, p_chat_id text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_user_id uuid;
BEGIN
  UPDATE public.telegram_link_tokens
     SET used_at = now()
   WHERE token = upper(p_token)
     AND used_at IS NULL
     AND expires_at > now()
  RETURNING user_id INTO v_user_id;
  IF v_user_id IS NULL THEN
    RETURN NULL;
  END IF;
  UPDATE public.profiles
     SET telegram_chat_id = p_chat_id,
         telegram_notifications_enabled = true,
         updated_at = now()
   WHERE id = v_user_id;
  RETURN v_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.unlink_telegram()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  UPDATE public.profiles
     SET telegram_chat_id = NULL, updated_at = now()
   WHERE id = auth.uid();
END;
$$;

CREATE OR REPLACE FUNCTION public.list_telegram_recipients(p_target_user_id uuid)
RETURNS TABLE(user_id uuid, chat_id text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id, telegram_chat_id
    FROM public.profiles
   WHERE telegram_chat_id IS NOT NULL
     AND telegram_notifications_enabled = true
     AND (p_target_user_id IS NULL OR id = p_target_user_id);
$$;

REVOKE ALL ON FUNCTION public.list_telegram_recipients(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_telegram_link_token() TO authenticated;
GRANT EXECUTE ON FUNCTION public.unlink_telegram() TO authenticated;
