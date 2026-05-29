CREATE OR REPLACE FUNCTION public.tg_welcome_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, title, body, level)
  VALUES (
    NEW.id,
    '🎉 Welcome to C7 Casinos!',
    'Your account is ready. Make your first deposit and claim your welcome bonus.',
    'info'
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE LOG 'tg_welcome_notification error: % %', SQLERRM, SQLSTATE;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_profile_welcome_notification ON public.profiles;
CREATE TRIGGER on_profile_welcome_notification
  AFTER INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.tg_welcome_notification();