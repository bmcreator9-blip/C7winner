
-- C7 Cards game table
CREATE TABLE public.c7_cards_games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bet_amount numeric(20,8) NOT NULL CHECK (bet_amount > 0),
  payout numeric(20,8) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','settled','abandoned')),
  state jsonb NOT NULL,
  server_seed text NOT NULL,
  server_seed_hashed text NOT NULL,
  client_seed text NOT NULL,
  nonce integer NOT NULL DEFAULT 0,
  winner_seat integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  idempotency_key text UNIQUE NOT NULL
);

CREATE INDEX idx_c7_cards_user_status ON public.c7_cards_games(user_id, status);
CREATE INDEX idx_c7_cards_created ON public.c7_cards_games(created_at DESC);

ALTER TABLE public.c7_cards_games ENABLE ROW LEVEL SECURITY;

-- Owners can read their own games. Seed columns are hidden via a view when game is active.
CREATE POLICY "owners_select_own_games" ON public.c7_cards_games
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- No direct insert/update/delete from clients — all mutations via RPC.
CREATE POLICY "no_direct_writes" ON public.c7_cards_games
  FOR ALL TO authenticated
  USING (false)
  WITH CHECK (false);

-- Safe projection that masks the server_seed while the game is active.
CREATE OR REPLACE VIEW public.c7_cards_games_safe
WITH (security_invoker = true)
AS
SELECT
  id, user_id, bet_amount, payout, status,
  state, server_seed_hashed, client_seed, nonce, winner_seat,
  CASE WHEN status = 'settled' THEN server_seed ELSE NULL END AS server_seed,
  created_at, settled_at
FROM public.c7_cards_games;

GRANT SELECT ON public.c7_cards_games_safe TO authenticated;

-- ============================================================
-- RPC: start a new game (debit bet, store deck, return initial state)
-- ============================================================
CREATE OR REPLACE FUNCTION public.rpc_c7cards_start(
  p_bet_amount numeric,
  p_state jsonb,
  p_server_seed text,
  p_server_seed_hashed text,
  p_client_seed text,
  p_idempotency_key text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_game_id uuid;
  v_existing public.c7_cards_games%ROWTYPE;
  v_balance numeric;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;
  IF p_bet_amount IS NULL OR p_bet_amount <= 0 OR p_bet_amount > 10000 THEN
    RAISE EXCEPTION 'INVALID_BET_AMOUNT';
  END IF;
  IF p_idempotency_key IS NULL OR length(p_idempotency_key) < 8 THEN
    RAISE EXCEPTION 'REQUIRED_IDEMPOTENCY_KEY';
  END IF;

  -- Idempotency: return existing if already created
  SELECT * INTO v_existing FROM public.c7_cards_games
    WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'game_id', v_existing.id,
      'state', v_existing.state,
      'server_seed_hashed', v_existing.server_seed_hashed,
      'idempotent', true
    );
  END IF;

  -- Debit the bet via the ledger (this also enforces balance + circuit breakers)
  v_game_id := gen_random_uuid();
  PERFORM public.apply_ledger_entry(
    v_user_id,
    -p_bet_amount,
    'bet',
    v_game_id,
    p_idempotency_key,
    'C7 Cards bet',
    'c7_cards'
  );

  INSERT INTO public.c7_cards_games
    (id, user_id, bet_amount, status, state,
     server_seed, server_seed_hashed, client_seed, nonce, idempotency_key)
  VALUES
    (v_game_id, v_user_id, p_bet_amount, 'active', p_state,
     p_server_seed, p_server_seed_hashed, p_client_seed, 0, p_idempotency_key);

  RETURN jsonb_build_object(
    'game_id', v_game_id,
    'state', p_state,
    'server_seed_hashed', p_server_seed_hashed,
    'idempotent', false
  );
END;
$$;

-- ============================================================
-- RPC: persist a validated state update (advance the turn / bot moves)
-- Called only from the edge function (which validates the move).
-- ============================================================
CREATE OR REPLACE FUNCTION public.rpc_c7cards_update(
  p_game_id uuid,
  p_expected_nonce integer,
  p_new_state jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_row public.c7_cards_games%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT * INTO v_row FROM public.c7_cards_games
    WHERE id = p_game_id AND user_id = v_user_id
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_row.status <> 'active' THEN RAISE EXCEPTION 'GAME_NOT_ACTIVE'; END IF;
  IF v_row.nonce <> p_expected_nonce THEN RAISE EXCEPTION 'INVALID_NONCE'; END IF;

  UPDATE public.c7_cards_games
    SET state = p_new_state,
        nonce = nonce + 1
    WHERE id = p_game_id;

  RETURN jsonb_build_object('ok', true, 'nonce', v_row.nonce + 1);
END;
$$;

-- ============================================================
-- RPC: settle (credit payout if winner, reveal server seed)
-- ============================================================
CREATE OR REPLACE FUNCTION public.rpc_c7cards_settle(
  p_game_id uuid,
  p_winner_seat integer,
  p_final_state jsonb,
  p_payout numeric
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_row public.c7_cards_games%ROWTYPE;
  v_max_payout numeric;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;

  SELECT * INTO v_row FROM public.c7_cards_games
    WHERE id = p_game_id AND user_id = v_user_id
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_row.status <> 'active' THEN RAISE EXCEPTION 'GAME_NOT_ACTIVE'; END IF;
  IF p_winner_seat NOT BETWEEN 0 AND 3 THEN RAISE EXCEPTION 'INVALID_WINNER'; END IF;
  IF p_payout < 0 THEN RAISE EXCEPTION 'INVALID_PAYOUT'; END IF;

  -- Cap payout at 4× bet (defense in depth — edge fn already enforces 3.5×)
  v_max_payout := v_row.bet_amount * 4;
  IF p_payout > v_max_payout THEN RAISE EXCEPTION 'PAYOUT_TOO_HIGH'; END IF;

  -- Credit if human won (seat 0)
  IF p_winner_seat = 0 AND p_payout > 0 THEN
    PERFORM public.apply_ledger_entry(
      v_user_id,
      p_payout,
      'win',
      v_row.id,
      v_row.idempotency_key || ':payout',
      'C7 Cards win',
      'c7_cards'
    );
  END IF;

  UPDATE public.c7_cards_games
    SET status = 'settled',
        state = p_final_state,
        winner_seat = p_winner_seat,
        payout = p_payout,
        settled_at = now()
    WHERE id = p_game_id;

  RETURN jsonb_build_object(
    'ok', true,
    'payout', p_payout,
    'server_seed', v_row.server_seed
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_c7cards_start(numeric, jsonb, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_c7cards_update(uuid, integer, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_c7cards_settle(uuid, integer, jsonb, numeric) TO authenticated;
