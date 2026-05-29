CREATE OR REPLACE FUNCTION public.rpc_user_stats(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _caller uuid := auth.uid();
  _is_admin boolean := false;
  _w record;
  _bets bigint := 0;
  _net numeric := 0;
BEGIN
  IF _caller IS NULL THEN
    RAISE EXCEPTION 'auth required';
  END IF;

  SELECT public.has_role(_caller, 'admin'::app_role) INTO _is_admin;
  IF _caller <> _user_id AND NOT _is_admin THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT balance, locked_balance, total_deposited, total_withdrawn,
         total_wagered, total_won, currency, created_at
    INTO _w
  FROM public.casino_wallets
  WHERE user_id = _user_id
  LIMIT 1;

  IF _w IS NULL THEN
    RETURN jsonb_build_object(
      'balance', 0, 'locked', 0,
      'total_deposited', 0, 'total_withdrawn', 0,
      'total_wagered', 0, 'total_won', 0,
      'bets_placed', 0, 'net_profit', 0,
      'currency', 'USD'
    );
  END IF;

  SELECT COUNT(*)
    INTO _bets
  FROM public.casino_transactions
  WHERE user_id = _user_id AND type = 'bet';

  _net := COALESCE(_w.total_won, 0) - COALESCE(_w.total_wagered, 0);

  RETURN jsonb_build_object(
    'balance',         COALESCE(_w.balance, 0),
    'locked',          COALESCE(_w.locked_balance, 0),
    'total_deposited', COALESCE(_w.total_deposited, 0),
    'total_withdrawn', COALESCE(_w.total_withdrawn, 0),
    'total_wagered',   COALESCE(_w.total_wagered, 0),
    'total_won',       COALESCE(_w.total_won, 0),
    'bets_placed',     _bets,
    'net_profit',      _net,
    'currency',        COALESCE(_w.currency, 'USD'),
    'member_since',    _w.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_user_stats(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_user_stats(uuid) TO authenticated, service_role;