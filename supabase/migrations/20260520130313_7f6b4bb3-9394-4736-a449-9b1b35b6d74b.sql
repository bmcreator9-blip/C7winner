CREATE OR REPLACE FUNCTION public.validate_game_session()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status NOT IN ('active', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid game session status';
  END IF;
  IF NEW.game_type NOT IN (
    'crash','mines','plinko','dice','coinflip','limbo','wheel','keno','hilo',
    'slots','roulette','blackjack','baccarat','teen_patti','andar_bahar',
    'dragon_tiger','rummy','fishing'
  ) THEN
    RAISE EXCEPTION 'Invalid game type: %', NEW.game_type;
  END IF;
  RETURN NEW;
END;
$function$;