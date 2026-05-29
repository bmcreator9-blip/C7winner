-- 1) Admin guard inside broadcast_notification (defense in depth on top of has_role check that was missing)
CREATE OR REPLACE FUNCTION public.broadcast_notification(
  p_title text,
  p_body text,
  p_level text DEFAULT 'info'::text,
  p_link text DEFAULT NULL::text,
  p_target_user_id uuid DEFAULT NULL::uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin role required';
  END IF;
  IF p_level NOT IN ('info','success','warn','error') THEN
    RAISE EXCEPTION 'Invalid level';
  END IF;
  INSERT INTO public.notifications(user_id, title, body, level, link, created_by)
  VALUES (p_target_user_id, p_title, p_body, p_level, p_link, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.broadcast_notification(text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.broadcast_notification(text, text, text, text, uuid) TO authenticated;

-- 2) Lock down atomic_portfolio_swap — only service_role (edge function) may call it directly
REVOKE EXECUTE ON FUNCTION public.atomic_portfolio_swap(text, text, numeric, numeric) FROM PUBLIC, anon, authenticated;

-- 3) Remove sensitive seed-bearing tables from the supabase_realtime publication
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'crash_rounds'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime DROP TABLE public.crash_rounds';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'game_sessions'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime DROP TABLE public.game_sessions';
  END IF;
END $$;