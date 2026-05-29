
CREATE OR REPLACE FUNCTION public.request_game_launch_notify(p_game_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'auth required';
  END IF;
  IF p_game_id IS NULL OR length(trim(p_game_id)) = 0 THEN
    RAISE EXCEPTION 'p_game_id required';
  END IF;
  INSERT INTO public.notifications(user_id, title, body, level, created_at)
  VALUES (
    auth.uid(),
    '🔔 You''re on the list!',
    'We''ll notify you when ' || p_game_id || ' goes live.',
    'info',
    now()
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.request_game_launch_notify(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_game_launch_notify(text) TO authenticated;
