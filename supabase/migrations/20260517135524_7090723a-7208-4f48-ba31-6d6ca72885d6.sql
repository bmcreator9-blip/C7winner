DROP INDEX IF EXISTS public.casino_bets_session_id_uniq;

DELETE FROM public.casino_bets a
USING public.casino_bets b
WHERE a.ctid < b.ctid AND a.session_id = b.session_id;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'casino_bets_session_id_key') THEN
    ALTER TABLE public.casino_bets ADD CONSTRAINT casino_bets_session_id_key UNIQUE (session_id);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.sync_casino_bet_from_session()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_win boolean;
BEGIN
  IF NEW.status <> 'completed' THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = NEW.user_id) THEN
    RETURN NEW;
  END IF;
  v_is_win := COALESCE(NEW.payout, 0) > COALESCE(NEW.bet_amount, 0);

  INSERT INTO public.casino_bets (
    session_id, user_id, game_type, bet_amount,
    multiplier, payout, profit, is_win, result, created_at
  ) VALUES (
    NEW.id, NEW.user_id, NEW.game_type, NEW.bet_amount,
    NEW.multiplier, COALESCE(NEW.payout, 0),
    COALESCE(NEW.profit, COALESCE(NEW.payout, 0) - NEW.bet_amount),
    v_is_win, COALESCE(NEW.game_data, '{}'::jsonb),
    COALESCE(NEW.completed_at, now())
  )
  ON CONFLICT (session_id) DO UPDATE SET
    bet_amount = EXCLUDED.bet_amount,
    multiplier = EXCLUDED.multiplier,
    payout = EXCLUDED.payout,
    profit = EXCLUDED.profit,
    is_win = EXCLUDED.is_win,
    result = EXCLUDED.result;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE LOG 'sync_casino_bet_from_session error: % %', SQLERRM, SQLSTATE;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_casino_bet_on_session ON public.game_sessions;
CREATE TRIGGER trg_sync_casino_bet_on_session
  AFTER INSERT OR UPDATE OF status, payout, profit, multiplier ON public.game_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_casino_bet_from_session();

INSERT INTO public.casino_bets (
  session_id, user_id, game_type, bet_amount,
  multiplier, payout, profit, is_win, result, created_at
)
SELECT
  gs.id, gs.user_id, gs.game_type, gs.bet_amount,
  gs.multiplier, COALESCE(gs.payout, 0),
  COALESCE(gs.profit, COALESCE(gs.payout, 0) - gs.bet_amount),
  COALESCE(gs.payout, 0) > COALESCE(gs.bet_amount, 0),
  COALESCE(gs.game_data, '{}'::jsonb),
  COALESCE(gs.completed_at, gs.created_at, now())
FROM public.game_sessions gs
JOIN auth.users u ON u.id = gs.user_id
WHERE gs.status = 'completed'
ON CONFLICT (session_id) DO NOTHING;