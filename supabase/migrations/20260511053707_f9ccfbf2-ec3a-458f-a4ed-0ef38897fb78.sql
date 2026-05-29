-- Fixtures
CREATE TABLE IF NOT EXISTS public.sports_fixtures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id text UNIQUE NOT NULL,
  sport text NOT NULL,
  league text NOT NULL,
  home_team text NOT NULL,
  away_team text NOT NULL,
  start_time timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','live','finished','cancelled')),
  home_score int,
  away_score int,
  home_odds numeric NOT NULL DEFAULT 2.0,
  draw_odds numeric,
  away_odds numeric NOT NULL DEFAULT 2.0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sports_fixtures_start ON public.sports_fixtures(start_time);
CREATE INDEX IF NOT EXISTS idx_sports_fixtures_status ON public.sports_fixtures(status, start_time);

ALTER TABLE public.sports_fixtures ENABLE ROW LEVEL SECURITY;

CREATE POLICY "anyone can read fixtures" ON public.sports_fixtures
  FOR SELECT TO authenticated, anon USING (true);
CREATE POLICY "deny client fixture inserts" ON public.sports_fixtures
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny client fixture updates" ON public.sports_fixtures
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny client fixture deletes" ON public.sports_fixtures
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- Bets
CREATE TABLE IF NOT EXISTS public.sports_bets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  fixture_id uuid NOT NULL REFERENCES public.sports_fixtures(id) ON DELETE CASCADE,
  selection text NOT NULL CHECK (selection IN ('home','draw','away')),
  stake numeric NOT NULL CHECK (stake > 0),
  odds_at_bet numeric NOT NULL CHECK (odds_at_bet > 1),
  potential_payout numeric NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','won','lost','void')),
  settled_at timestamptz,
  payout numeric,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sports_bets_user ON public.sports_bets(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sports_bets_fixture ON public.sports_bets(fixture_id, status);

ALTER TABLE public.sports_bets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users read own sports bets" ON public.sports_bets
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "admins read all sports bets" ON public.sports_bets
  FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'));
CREATE POLICY "deny client sports_bets insert" ON public.sports_bets
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "deny client sports_bets update" ON public.sports_bets
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny client sports_bets delete" ON public.sports_bets
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- Place bet
CREATE OR REPLACE FUNCTION public.place_sports_bet(
  p_fixture_id uuid,
  p_selection text,
  p_stake numeric
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_fix public.sports_fixtures%ROWTYPE;
  v_odds numeric;
  v_payout numeric;
  v_bet_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_selection NOT IN ('home','draw','away') THEN RAISE EXCEPTION 'Invalid selection'; END IF;
  IF p_stake IS NULL OR p_stake < 1 OR p_stake > 10000 THEN RAISE EXCEPTION 'Stake must be between $1 and $10,000'; END IF;

  SELECT * INTO v_fix FROM public.sports_fixtures WHERE id = p_fixture_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fixture not found'; END IF;
  IF v_fix.status <> 'scheduled' THEN RAISE EXCEPTION 'Betting closed for this fixture'; END IF;
  IF v_fix.start_time <= now() THEN RAISE EXCEPTION 'Match has already started'; END IF;

  v_odds := CASE p_selection
    WHEN 'home' THEN v_fix.home_odds
    WHEN 'away' THEN v_fix.away_odds
    ELSE v_fix.draw_odds END;

  IF v_odds IS NULL OR v_odds <= 1 THEN RAISE EXCEPTION 'Selection unavailable'; END IF;

  v_payout := round((p_stake * v_odds)::numeric, 2);

  -- Debit stake from casino wallet
  PERFORM public.update_casino_balance(
    v_user, -p_stake, 'sports_bet', NULL,
    format('%s vs %s · %s @ %s', v_fix.home_team, v_fix.away_team, p_selection, v_odds)
  );

  INSERT INTO public.sports_bets (user_id, fixture_id, selection, stake, odds_at_bet, potential_payout)
  VALUES (v_user, p_fixture_id, p_selection, p_stake, v_odds, v_payout)
  RETURNING id INTO v_bet_id;

  RETURN v_bet_id;
END;
$$;

-- Settle all pending bets for a fixture (admin/system)
CREATE OR REPLACE FUNCTION public.settle_sports_bets(
  p_fixture_id uuid,
  p_home_score int,
  p_away_score int
) RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_winner text;
  v_count int := 0;
  v_bet record;
BEGIN
  -- Caller must be admin OR service role (auth.uid() IS NULL)
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  IF p_home_score > p_away_score THEN v_winner := 'home';
  ELSIF p_away_score > p_home_score THEN v_winner := 'away';
  ELSE v_winner := 'draw';
  END IF;

  UPDATE public.sports_fixtures
     SET status = 'finished',
         home_score = p_home_score,
         away_score = p_away_score,
         updated_at = now()
   WHERE id = p_fixture_id;

  FOR v_bet IN SELECT * FROM public.sports_bets WHERE fixture_id = p_fixture_id AND status = 'pending'
  LOOP
    IF v_bet.selection = v_winner THEN
      UPDATE public.sports_bets
         SET status = 'won', settled_at = now(), payout = v_bet.potential_payout
       WHERE id = v_bet.id;
      PERFORM public.update_casino_balance(
        v_bet.user_id, v_bet.potential_payout, 'sports_win', v_bet.id,
        format('Sports win · payout $%s', v_bet.potential_payout)
      );
    ELSE
      UPDATE public.sports_bets
         SET status = 'lost', settled_at = now(), payout = 0
       WHERE id = v_bet.id;
    END IF;
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- Upsert helper for sync edge function
CREATE OR REPLACE FUNCTION public.upsert_sports_fixture(
  p_external_id text,
  p_sport text,
  p_league text,
  p_home_team text,
  p_away_team text,
  p_start_time timestamptz,
  p_home_odds numeric,
  p_draw_odds numeric,
  p_away_odds numeric
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_id uuid;
BEGIN
  -- system/admin only
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  INSERT INTO public.sports_fixtures (external_id, sport, league, home_team, away_team, start_time, home_odds, draw_odds, away_odds)
  VALUES (p_external_id, p_sport, p_league, p_home_team, p_away_team, p_start_time, p_home_odds, p_draw_odds, p_away_odds)
  ON CONFLICT (external_id) DO UPDATE
    SET start_time = EXCLUDED.start_time,
        home_odds = EXCLUDED.home_odds,
        draw_odds = EXCLUDED.draw_odds,
        away_odds = EXCLUDED.away_odds,
        updated_at = now()
    WHERE sports_fixtures.status = 'scheduled'
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;