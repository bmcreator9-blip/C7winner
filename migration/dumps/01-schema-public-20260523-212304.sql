--
-- PostgreSQL database dump
--

\restrict YbkrSJfAfpqY44Oi5Wtf2CkBkadVtlI0aeDaRSO6WOSc3kU8AYiyXsrqg8Z1A6R

-- Dumped from database version 17.6
-- Dumped by pg_dump version 17.9

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'SQL_ASCII';
SET standard_conforming_strings = off;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET escape_string_warning = off;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA public;


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: app_role; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.app_role AS ENUM (
    'admin',
    'moderator',
    'user'
);


--
-- Name: _log_audit(uuid, text, jsonb, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public._log_audit(p_user uuid, p_event text, p_details jsonb DEFAULT NULL::jsonb, p_amount numeric DEFAULT NULL::numeric) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
  VALUES (p_user, p_event, p_details, p_amount, 'rpc');
$$;


--
-- Name: admin_credit_upi_deposit(uuid, text, numeric, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_credit_upi_deposit(p_deposit_id uuid, p_action text, p_usdt_amount numeric DEFAULT NULL::numeric, p_note text DEFAULT NULL::text) RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v public.upi_deposits%ROWTYPE;
  v_amount NUMERIC;
BEGIN
  IF NOT has_role(auth.uid(),'admin'::app_role) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT * INTO v FROM public.upi_deposits WHERE id = p_deposit_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Deposit not found'; END IF;
  IF v.status <> 'pending' THEN
    RETURN json_build_object('success', false, 'message', 'Already processed', 'status', v.status);
  END IF;

  IF p_action = 'reject' THEN
    UPDATE public.upi_deposits
       SET status='rejected', review_note=p_note, reviewed_by=auth.uid(), reviewed_at=now()
     WHERE id = p_deposit_id;
    RETURN json_build_object('success', true, 'status', 'rejected');
  ELSIF p_action = 'approve' THEN
    v_amount := COALESCE(p_usdt_amount, ROUND((v.amount_inr / 83.0)::numeric, 2));
    PERFORM public.update_casino_balance(
      v.user_id, v_amount, 'deposit', v.id,
      format('UPI deposit INR %s (UTR %s)', v.amount_inr, v.utr_reference));
    UPDATE public.upi_deposits
       SET status='credited', amount_usdt=v_amount, review_note=p_note,
           reviewed_by=auth.uid(), reviewed_at=now(), credited_at=now()
     WHERE id = p_deposit_id;
    RETURN json_build_object('success', true, 'status', 'credited',
                             'amount_usdt', v_amount, 'user_id', v.user_id);
  ELSE
    RAISE EXCEPTION 'Invalid action';
  END IF;
END $$;


--
-- Name: admin_force_complete_withdrawal(uuid, text, boolean, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_force_complete_withdrawal(p_withdrawal_id uuid, p_tx_hash text DEFAULT NULL::text, p_mark_failed boolean DEFAULT false, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_w public.crypto_withdrawals%ROWTYPE;
  v_tx text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT * INTO v_w FROM public.crypto_withdrawals WHERE id = p_withdrawal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Withdrawal not found'; END IF;
  IF v_w.status NOT IN ('processing','pending') THEN
    RAISE EXCEPTION 'Withdrawal is already %', v_w.status;
  END IF;

  IF p_mark_failed THEN
    -- Refund the user
    PERFORM public.update_casino_balance(
      v_w.user_id, v_w.amount, 'withdrawal_refund',
      v_w.id, format('Force-failed: %s', COALESCE(p_reason,'admin override'))
    );
    UPDATE public.crypto_withdrawals
       SET status = 'rejected',
           review_note = COALESCE(p_reason, 'Force-failed by admin'),
           reviewed_by = auth.uid(),
           processed_at = now()
     WHERE id = p_withdrawal_id;
  ELSE
    v_tx := COALESCE(p_tx_hash, 'manual_' || substr(replace(gen_random_uuid()::text,'-',''),1,16));
    UPDATE public.crypto_withdrawals
       SET status = 'completed',
           tx_hash = v_tx,
           reviewed_by = auth.uid(),
           processed_at = COALESCE(processed_at, now())
     WHERE id = p_withdrawal_id;
  END IF;

  INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
  VALUES (auth.uid(), 'admin_withdrawal_force_completed',
    jsonb_build_object('withdrawal_id', p_withdrawal_id,
                       'mark_failed', p_mark_failed,
                       'tx_hash', v_tx,
                       'reason', p_reason),
    v_w.amount, 'rpc');

  RETURN jsonb_build_object('success', true, 'tx_hash', v_tx, 'status',
    CASE WHEN p_mark_failed THEN 'rejected' ELSE 'completed' END);
END;
$$;


--
-- Name: admin_list_active_game_sessions(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_list_active_game_sessions(p_limit integer DEFAULT 50) RETURNS TABLE(id uuid, user_id uuid, game_type text, status text, bet_amount numeric, server_seed_hash text, client_seed text, nonce integer, multiplier numeric, payout numeric, profit numeric, game_data jsonb, created_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF p_limit < 1 OR p_limit > 500 THEN p_limit := 50; END IF;

  RETURN QUERY
  SELECT gs.id, gs.user_id, gs.game_type, gs.status, gs.bet_amount,
         gs.server_seed_hash, gs.client_seed, gs.nonce,
         gs.multiplier, gs.payout, gs.profit,
         gs.game_data, gs.created_at
  FROM public.game_sessions gs
  WHERE gs.status <> 'completed'
  ORDER BY gs.created_at DESC
  LIMIT p_limit;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid,
    event_type text NOT NULL,
    event_details jsonb,
    ip_address text,
    user_agent text,
    created_at timestamp with time zone DEFAULT now(),
    source text,
    status text,
    amount numeric
);


--
-- Name: admin_list_audit_logs(text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_list_audit_logs(p_event_filter text, p_limit integer) RETURNS SETOF public.audit_logs
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 500 THEN p_limit := 100; END IF;
  RETURN QUERY
    SELECT * FROM public.audit_logs
    WHERE p_event_filter IS NULL OR event_type ILIKE '%' || p_event_filter || '%'
    ORDER BY created_at DESC LIMIT p_limit;
END $$;


--
-- Name: bonus_campaigns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bonus_campaigns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    amount numeric DEFAULT 0 NOT NULL,
    wagering_req numeric DEFAULT 1 NOT NULL,
    expiry timestamp with time zone,
    max_users integer DEFAULT 100 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    claimed_count integer DEFAULT 0 NOT NULL,
    total_given numeric DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: admin_list_bonuses(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_list_bonuses() RETURNS SETOF public.bonus_campaigns
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT * FROM public.bonus_campaigns
  WHERE public.has_role(auth.uid(),'admin')
  ORDER BY created_at DESC;
$$;


--
-- Name: admin_list_cron_jobs(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_list_cron_jobs() RETURNS TABLE(jobname text, schedule text, active boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'cron'
    AS $$
BEGIN
  IF NOT has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN QUERY SELECT j.jobname::text, j.schedule::text, j.active FROM cron.job j;
END;
$$;


--
-- Name: admin_list_small_pending_withdrawals(numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_list_small_pending_withdrawals(p_max_amount numeric DEFAULT 50) RETURNS TABLE(id uuid, amount numeric, chain text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  RETURN QUERY
  SELECT w.id, w.amount, w.chain
  FROM public.crypto_withdrawals w
  WHERE w.status = 'pending' AND w.amount <= p_max_amount
  ORDER BY w.created_at ASC;
END $$;


--
-- Name: admin_pending_withdrawals_with_profile(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_pending_withdrawals_with_profile(p_limit integer DEFAULT 100) RETURNS TABLE(id uuid, tx_code text, user_id uuid, masked_email text, chain text, to_address text, amount numeric, fee numeric, net_amount numeric, status text, tx_hash text, review_note text, created_at timestamp with time zone, processed_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_limit < 1 OR p_limit > 500 THEN p_limit := 100; END IF;

  RETURN QUERY
  SELECT w.id, w.tx_code, w.user_id,
    CASE WHEN p.email IS NULL THEN '—'
         ELSE regexp_replace(p.email, '(^.).*(@.*$)', '\1***\2') END,
    w.chain, w.to_address, w.amount, w.fee, w.net_amount,
    w.status, w.tx_hash, w.review_note, w.created_at, w.processed_at
  FROM public.crypto_withdrawals w
  LEFT JOIN public.profiles p ON p.id = w.user_id
  WHERE w.status IN ('pending','processing','rejected','completed')
  ORDER BY
    CASE w.status WHEN 'pending' THEN 0 WHEN 'processing' THEN 1 ELSE 2 END,
    w.created_at DESC
  LIMIT p_limit;
END $_$;


--
-- Name: admin_reset_user_balance(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_reset_user_balance(target_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  UPDATE public.casino_wallets
    SET balance = 0,
        total_deposited = 0,
        total_won = 0,
        updated_at = now()
    WHERE user_id = target_user_id;

  INSERT INTO public.audit_logs(action, actor_id, target_id, details)
    VALUES ('admin_reset_balance', auth.uid(), target_user_id,
            jsonb_build_object('reason','dev_data_cleanup'));
END;
$$;


--
-- Name: admin_resolve_payout(uuid, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_resolve_payout(p_id uuid, p_action text, p_tx_reference text DEFAULT NULL::text, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_row public.payout_requests%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_action NOT IN ('approve','complete','reject') THEN
    RAISE EXCEPTION 'Invalid action';
  END IF;

  SELECT * INTO v_row FROM public.payout_requests
   WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found'; END IF;
  IF v_row.status IN ('completed','rejected','cancelled') THEN
    RAISE EXCEPTION 'Already %', v_row.status;
  END IF;

  IF p_action = 'approve' THEN
    IF v_row.status <> 'pending' THEN RAISE EXCEPTION 'Must be pending to approve'; END IF;
    UPDATE public.payout_requests
       SET status = 'processing', reviewed_by = auth.uid(),
           review_note = COALESCE(p_reason, review_note)
     WHERE id = p_id;

  ELSIF p_action = 'complete' THEN
    IF v_row.status NOT IN ('pending','processing') THEN
      RAISE EXCEPTION 'Cannot complete from %', v_row.status;
    END IF;
    UPDATE public.payout_requests
       SET status = 'completed', reviewed_by = auth.uid(),
           processed_at = now(),
           tx_reference = COALESCE(p_tx_reference, tx_reference),
           review_note = COALESCE(p_reason, review_note)
     WHERE id = p_id;

  ELSE -- reject
    PERFORM public.update_casino_balance(
      v_row.user_id, v_row.amount_usd, 'withdrawal_refund', v_row.id,
      format('Rejected %s payout: %s', v_row.method, COALESCE(p_reason,'admin reject'))
    );
    UPDATE public.payout_requests
       SET status = 'rejected', reviewed_by = auth.uid(),
           processed_at = now(),
           review_note = COALESCE(p_reason, 'admin reject')
     WHERE id = p_id;
  END IF;

  INSERT INTO public.audit_logs(user_id, event_type, event_details, amount, source)
  VALUES (auth.uid(), 'admin_payout_' || p_action,
    jsonb_build_object('id', p_id, 'tx_ref', p_tx_reference, 'reason', p_reason),
    v_row.amount_usd, 'rpc');

  RETURN jsonb_build_object('ok', true, 'status',
    CASE p_action WHEN 'approve' THEN 'processing'
                  WHEN 'complete' THEN 'completed'
                  ELSE 'rejected' END);
END;
$$;


--
-- Name: admin_revenue_summary(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_revenue_summary() RETURNS TABLE(fee_type text, today numeric, week numeric, month numeric, all_time numeric)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN QUERY
  SELECT pre.fee_type,
    COALESCE(SUM(pre.amount) FILTER (WHERE pre.created_at >= date_trunc('day', now())), 0) AS today,
    COALESCE(SUM(pre.amount) FILTER (WHERE pre.created_at >= now() - interval '7 days'), 0) AS week,
    COALESCE(SUM(pre.amount) FILTER (WHERE pre.created_at >= now() - interval '30 days'), 0) AS month,
    COALESCE(SUM(pre.amount), 0) AS all_time
  FROM public.platform_revenue_entries pre
  GROUP BY pre.fee_type
  ORDER BY all_time DESC;
END $$;


--
-- Name: admin_set_wallet_live_balance(text, text, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_set_wallet_live_balance(p_chain text, p_wallet_type text, p_balance numeric, p_native numeric) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  UPDATE public.platform_wallets
     SET balance        = COALESCE(p_balance, balance),
         native_balance = COALESCE(p_native, native_balance),
         last_synced_at = now(),
         updated_at     = now()
   WHERE chain = p_chain AND wallet_type = p_wallet_type;
END $$;


--
-- Name: admin_treasury_recent_tx(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_treasury_recent_tx(p_limit integer DEFAULT 20) RETURNS TABLE(direction text, id uuid, user_label text, chain text, amount numeric, status text, tx_hash text, address text, created_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_limit < 1 OR p_limit > 200 THEN p_limit := 20; END IF;

  RETURN QUERY
  SELECT * FROM (
    SELECT 'IN'::text AS direction, d.id, COALESCE(regexp_replace(p.email,'(^.).*(@.*$)','\1***\2'),'—') AS user_label,
           d.chain, d.amount, d.status, d.tx_hash, d.deposit_address AS address, d.created_at
    FROM public.crypto_deposits d
    LEFT JOIN public.profiles p ON p.id = d.user_id
    UNION ALL
    SELECT 'OUT'::text, w.id, COALESCE(regexp_replace(p.email,'(^.).*(@.*$)','\1***\2'),'—'),
           w.chain, w.amount, w.status, w.tx_hash, w.to_address, w.created_at
    FROM public.crypto_withdrawals w
    LEFT JOIN public.profiles p ON p.id = w.user_id
    UNION ALL
    SELECT 'OWNER'::text, o.id, 'admin'::text, o.chain, o.amount, o.status,
           o.tx_hash, o.to_address, o.created_at
    FROM public.owner_withdrawals o
  ) t
  ORDER BY t.created_at DESC
  LIMIT p_limit;
END $_$;


--
-- Name: admin_update_platform_fees(numeric, numeric, numeric, numeric, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_update_platform_fees(p_withdrawal_flat numeric, p_withdrawal_pct numeric, p_sports_bet_pct numeric, p_trading_open_pct numeric, p_trading_close_pct numeric, p_deposit_pct numeric) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_withdrawal_flat < 0 OR p_withdrawal_pct < 0 OR p_withdrawal_pct > 0.5
     OR p_sports_bet_pct < 0 OR p_sports_bet_pct > 0.5
     OR p_trading_open_pct < 0 OR p_trading_open_pct > 0.1
     OR p_trading_close_pct < 0 OR p_trading_close_pct > 0.1
     OR p_deposit_pct < 0 OR p_deposit_pct > 0.5
  THEN RAISE EXCEPTION 'Fee values out of allowed range'; END IF;

  UPDATE public.platform_fees SET
    withdrawal_flat = p_withdrawal_flat,
    withdrawal_pct = p_withdrawal_pct,
    sports_bet_pct = p_sports_bet_pct,
    trading_open_pct = p_trading_open_pct,
    trading_close_pct = p_trading_close_pct,
    deposit_pct = p_deposit_pct,
    updated_at = now(),
    updated_by = auth.uid()
  WHERE id = 'default';

  INSERT INTO public.audit_logs (user_id, event_type, event_details)
  VALUES (auth.uid(), 'admin_action', jsonb_build_object(
    'action','update_platform_fees',
    'withdrawal_flat',p_withdrawal_flat,'withdrawal_pct',p_withdrawal_pct,
    'sports_bet_pct',p_sports_bet_pct,'trading_open_pct',p_trading_open_pct,
    'trading_close_pct',p_trading_close_pct,'deposit_pct',p_deposit_pct
  ));
END $$;


--
-- Name: admin_upsert_bonus(uuid, text, numeric, numeric, timestamp with time zone, integer, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_upsert_bonus(p_id uuid, p_name text, p_amount numeric, p_wagering numeric, p_expiry timestamp with time zone, p_max_users integer, p_active boolean) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.bonus_campaigns(name, amount, wagering_req, expiry, max_users, is_active)
    VALUES (p_name, p_amount, p_wagering, p_expiry, p_max_users, p_active) RETURNING id INTO v_id;
  ELSE
    UPDATE public.bonus_campaigns SET name=p_name, amount=p_amount, wagering_req=p_wagering,
      expiry=p_expiry, max_users=p_max_users, is_active=p_active WHERE id=p_id RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END $$;


--
-- Name: admin_upsert_cold_wallet(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.admin_upsert_cold_wallet(p_chain text, p_address text, p_label text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_chain NOT IN ('TRC20','ERC20','BEP20','BTC') THEN RAISE EXCEPTION 'Invalid chain'; END IF;
  IF p_address IS NULL OR length(trim(p_address)) < 20 OR length(p_address) > 100 THEN
    RAISE EXCEPTION 'Invalid address';
  END IF;

  INSERT INTO public.platform_wallets (wallet_type, chain, wallet_address, label, balance)
  VALUES ('cold', p_chain, trim(p_address), NULLIF(trim(coalesce(p_label,'')), ''), 0)
  ON CONFLICT (wallet_type, chain) DO UPDATE
    SET wallet_address = EXCLUDED.wallet_address,
        label          = EXCLUDED.label,
        updated_at     = now()
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs(user_id, event_type, event_details, source)
  VALUES (auth.uid(), 'admin_cold_wallet_upsert',
    jsonb_build_object('chain', p_chain, 'address', p_address, 'label', p_label), 'rpc');
  RETURN v_id;
END $$;


--
-- Name: apply_ledger_entry(uuid, numeric, text, uuid, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.apply_ledger_entry(p_user_id uuid, p_amount numeric, p_type text, p_reference_id uuid, p_idempotency_key text, p_description text DEFAULT NULL::text, p_game_type text DEFAULT NULL::text) RETURNS numeric
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_existing numeric; v_before numeric; v_after numeric; v_quar boolean; v_scope text;
BEGIN
  PERFORM set_config('app.ledger_engine', 'on', true);

  -- Map ledger type → breaker scope
  v_scope := CASE p_type
    WHEN 'deposit' THEN 'deposits'
    WHEN 'withdrawal' THEN 'withdrawals'
    WHEN 'bet' THEN 'bets'
    WHEN 'win' THEN 'bets'
    WHEN 'admin_credit' THEN 'admin_credits'
    WHEN 'admin_debit' THEN 'admin_credits'
    ELSE NULL
  END;
  IF v_scope IS NOT NULL THEN PERFORM public.rpc_assert_breaker_closed(v_scope); END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT balance_after INTO v_existing FROM public.casino_transactions WHERE idempotency_key = p_idempotency_key;
    IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

  SELECT balance, quarantine INTO v_before, v_quar
    FROM public.casino_wallets WHERE user_id = p_user_id AND currency='USDT' FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.casino_wallets (user_id, balance, currency) VALUES (p_user_id, 0, 'USDT');
    v_before := 0; v_quar := false;
  END IF;

  IF v_quar AND COALESCE(current_setting('app.containment_bypass', true),'') <> 'on' THEN
    RAISE EXCEPTION 'E_WALLET_QUARANTINED' USING ERRCODE = 'P0001';
  END IF;

  v_after := v_before + p_amount;
  IF v_after < 0 THEN RAISE EXCEPTION 'INSUFFICIENT_BALANCE'; END IF;

  UPDATE public.casino_wallets SET
    balance = v_after,
    total_wagered   = CASE WHEN p_type='bet'      THEN total_wagered + ABS(p_amount) ELSE total_wagered END,
    total_won       = CASE WHEN p_type='win'      THEN total_won + p_amount          ELSE total_won END,
    total_deposited = CASE WHEN p_type='deposit'  THEN COALESCE(total_deposited,0) + p_amount ELSE total_deposited END,
    total_withdrawn = CASE WHEN p_type='withdrawal' THEN COALESCE(total_withdrawn,0) + ABS(p_amount) ELSE total_withdrawn END,
    updated_at = now()
  WHERE user_id = p_user_id AND currency='USDT';

  INSERT INTO public.casino_transactions
    (user_id, amount, type, reference_id, idempotency_key, balance_before, balance_after, description, game_type, currency, engine)
  VALUES (p_user_id, p_amount, p_type, p_reference_id, p_idempotency_key, v_before, v_after, p_description, p_game_type, 'USDT', 'v2');

  IF p_type = 'bet' THEN
    UPDATE public.bonus_claims
      SET wagered_so_far = wagered_so_far + ABS(p_amount),
          status = CASE WHEN wagered_so_far + ABS(p_amount) >= wagering_req THEN 'completed' ELSE status END,
          completed_at = CASE WHEN wagered_so_far + ABS(p_amount) >= wagering_req AND completed_at IS NULL THEN now() ELSE completed_at END
      WHERE user_id = p_user_id AND status = 'active';
  END IF;

  RETURN v_after;
END $$;


--
-- Name: assert_admin_high_risk(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.assert_admin_high_risk() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_fresh boolean;
BEGIN
  IF NOT has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.admin_pin_sessions
     WHERE user_id = auth.uid()
       AND expires_at > now()
       AND created_at > now() - interval '5 minutes'
  ) INTO v_fresh;
  IF NOT v_fresh THEN
    RAISE EXCEPTION 'HIGH_RISK_PIN_STALE';
  END IF;
END;
$$;


--
-- Name: atomic_portfolio_swap(text, text, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.atomic_portfolio_swap(p_from_token text, p_to_token text, p_from_amount numeric, p_to_amount numeric) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user uuid := auth.uid();
  v_updated int;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_from_amount <= 0 OR p_to_amount <= 0 THEN RAISE EXCEPTION 'Invalid amount'; END IF;
  IF p_from_token = p_to_token THEN RAISE EXCEPTION 'Cannot swap same token'; END IF;

  UPDATE public.portfolios
     SET amount = amount - p_from_amount, updated_at = now()
   WHERE user_id = v_user AND token_symbol = p_from_token AND amount >= p_from_amount;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Insufficient balance';
  END IF;

  INSERT INTO public.portfolios (user_id, token_symbol, token_name, amount)
  VALUES (v_user, p_to_token, p_to_token, p_to_amount)
  ON CONFLICT (user_id, token_symbol)
  DO UPDATE SET amount = public.portfolios.amount + EXCLUDED.amount, updated_at = now();
END;
$$;


--
-- Name: attach_referrer(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.attach_referrer(p_code text) RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user UUID := auth.uid();
  v_ref UUID;
  v_existing UUID;
  v_code TEXT := upper(coalesce(p_code,''));
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF v_code = '' THEN RETURN json_build_object('success', false, 'message', 'No code'); END IF;

  SELECT referred_by INTO v_existing FROM public.profiles WHERE id = v_user;
  IF v_existing IS NOT NULL THEN
    RETURN json_build_object('success', false, 'message', 'Already referred');
  END IF;

  SELECT id INTO v_ref FROM public.profiles WHERE referral_code = v_code AND id <> v_user;
  IF v_ref IS NULL THEN
    RETURN json_build_object('success', false, 'message', 'Invalid code');
  END IF;

  UPDATE public.profiles SET referred_by = v_ref WHERE id = v_user;
  INSERT INTO public.referrals(referrer_id, referee_id)
  VALUES (v_ref, v_user) ON CONFLICT (referee_id) DO NOTHING;
  RETURN json_build_object('success', true);
END $$;


--
-- Name: broadcast_notification(text, text, text, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.broadcast_notification(p_title text, p_body text, p_level text DEFAULT 'info'::text, p_link text DEFAULT NULL::text, p_target_user_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
$$;


--
-- Name: cancel_payout_request(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cancel_payout_request(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_row public.payout_requests%ROWTYPE;
  v_balance numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT * INTO v_row FROM public.payout_requests
   WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found'; END IF;
  IF v_row.user_id <> auth.uid() AND NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF v_row.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending requests can be cancelled';
  END IF;

  v_balance := public.update_casino_balance(
    v_row.user_id, v_row.amount_usd, 'withdrawal_refund', v_row.id,
    format('Cancelled %s payout', v_row.method)
  );

  UPDATE public.payout_requests
     SET status = 'cancelled', processed_at = now()
   WHERE id = p_id;

  INSERT INTO public.audit_logs(user_id, event_type, event_details, amount, source)
  VALUES (auth.uid(), 'payout_cancelled',
    jsonb_build_object('id', p_id, 'by', auth.uid()),
    v_row.amount_usd, 'rpc');

  RETURN jsonb_build_object('ok', true, 'balance', v_balance);
END;
$$;


--
-- Name: casino_transfer_atomic(text, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.casino_transfer_atomic(p_direction text, p_amount numeric) RETURNS numeric
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_portfolio_amt numeric;
  v_casino_balance numeric;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 1000000 THEN
    RAISE EXCEPTION 'Invalid amount';
  END IF;
  IF p_direction NOT IN ('to_casino', 'from_casino') THEN
    RAISE EXCEPTION 'Invalid direction';
  END IF;

  -- Ensure casino wallet exists
  INSERT INTO public.casino_wallets (user_id, balance, currency)
  VALUES (v_user_id, 0, 'USDT')
  ON CONFLICT (user_id, currency) DO NOTHING;

  IF p_direction = 'to_casino' THEN
    -- Lock portfolio row
    SELECT amount INTO v_portfolio_amt
    FROM public.portfolios
    WHERE user_id = v_user_id AND token_symbol = 'USDT'
    FOR UPDATE;

    IF v_portfolio_amt IS NULL OR v_portfolio_amt < p_amount THEN
      RAISE EXCEPTION 'Insufficient trading wallet balance';
    END IF;

    UPDATE public.portfolios
    SET amount = amount - p_amount, updated_at = now()
    WHERE user_id = v_user_id AND token_symbol = 'USDT';

    v_casino_balance := public.update_casino_balance(
      v_user_id, p_amount, 'deposit', NULL, 'Transfer from trading wallet'
    );
  ELSE
    -- from_casino: deduct casino first (it raises if insufficient)
    v_casino_balance := public.update_casino_balance(
      v_user_id, -p_amount, 'withdraw', NULL, 'Transfer to trading wallet'
    );

    INSERT INTO public.portfolios (user_id, token_symbol, amount)
    VALUES (v_user_id, 'USDT', p_amount)
    ON CONFLICT (user_id, token_symbol)
    DO UPDATE SET amount = public.portfolios.amount + EXCLUDED.amount, updated_at = now();
  END IF;

  RETURN v_casino_balance;
END;
$$;


--
-- Name: casino_wallets_ledger_only(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.casino_wallets_ledger_only() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_flag text;
BEGIN
  v_flag := current_setting('app.ledger_engine', true);
  IF v_flag IS DISTINCT FROM 'on' THEN
    IF NEW.balance         IS DISTINCT FROM OLD.balance
    OR NEW.locked_balance  IS DISTINCT FROM OLD.locked_balance
    OR NEW.total_wagered   IS DISTINCT FROM OLD.total_wagered
    OR NEW.total_won       IS DISTINCT FROM OLD.total_won
    OR NEW.total_deposited IS DISTINCT FROM OLD.total_deposited
    OR NEW.total_withdrawn IS DISTINCT FROM OLD.total_withdrawn
    THEN
      RAISE EXCEPTION 'casino_wallets financial fields are ledger-only. Use apply_ledger_entry.' USING ERRCODE='check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;


--
-- Name: casino_wallets_no_seed_balance(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.casino_wallets_no_seed_balance() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_flag text;
BEGIN
  v_flag := current_setting('app.ledger_engine', true);
  IF v_flag IS DISTINCT FROM 'on' THEN
    IF COALESCE(NEW.balance,0)<>0 OR COALESCE(NEW.locked_balance,0)<>0
    OR COALESCE(NEW.total_wagered,0)<>0 OR COALESCE(NEW.total_won,0)<>0
    OR COALESCE(NEW.total_deposited,0)<>0 OR COALESCE(NEW.total_withdrawn,0)<>0 THEN
      RAISE EXCEPTION 'casino_wallets must seed at zero. Use apply_ledger_entry to credit.' USING ERRCODE='check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;


--
-- Name: ccavenue_claim_credit(text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ccavenue_claim_credit(p_order_id text, p_tracking_id text DEFAULT NULL::text, p_response jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_row public.ccavenue_orders%ROWTYPE;
  v_usdt numeric;
  v_rate numeric;
  v_result jsonb;
BEGIN
  UPDATE public.ccavenue_orders
     SET status = 'success',
         tracking_id = COALESCE(p_tracking_id, tracking_id),
         response_data = COALESCE(p_response, response_data),
         processed_at = now()
   WHERE order_id = p_order_id
     AND status <> 'success'
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('credited', false, 'reason', 'already_processed_or_missing');
  END IF;

  SELECT inr_usdt_rate INTO v_rate FROM public.admin_casino_config WHERE id = 'default';
  IF v_rate IS NULL OR v_rate < 70 OR v_rate > 110 THEN v_rate := 86; END IF;

  v_usdt := CASE WHEN v_row.currency = 'INR'
                 THEN round((v_row.amount / v_rate)::numeric, 2)
                 ELSE v_row.amount END;

  -- Route through V2 ledger engine (breakers, hash chain, idempotency)
  v_result := public.rpc_process_deposit(
    v_row.user_id,
    v_usdt,
    p_order_id,
    'ccavenue',
    format('CCAvenue %s %s (order %s, track %s)',
           v_row.currency, v_row.amount, p_order_id, COALESCE(p_tracking_id, '-'))
  );

  RETURN jsonb_build_object(
    'credited', true,
    'user_id', v_row.user_id,
    'usdt_amount', v_usdt,
    'currency', v_row.currency,
    'amount', v_row.amount,
    'ledger', v_result
  );
END;
$$;


--
-- Name: check_bet_rate_limit(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_bet_rate_limit(p_user_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM public.casino_bets
  WHERE user_id = p_user_id
    AND created_at > now() - interval '1 minute';
  
  RETURN v_count < 10;
END;
$$;


--
-- Name: check_chat_rate_limit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_chat_rate_limit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_count int;
BEGIN
  SELECT COUNT(*) INTO v_count FROM public.chat_messages
   WHERE user_id = NEW.user_id AND created_at > now() - interval '1 minute';
  IF v_count >= 10 THEN
    RAISE EXCEPTION 'Rate limit: max 10 messages per minute';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: check_hot_wallet_alerts(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_hot_wallet_alerts() RETURNS TABLE(chain text, balance numeric, min_balance_alert numeric, is_low boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT 
    pw.chain,
    pw.balance,
    pw.min_balance_alert,
    pw.balance < pw.min_balance_alert AS is_low
  FROM public.platform_wallets pw
  WHERE pw.wallet_type = 'hot';
$$;


--
-- Name: check_rate_limit(uuid, text, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_rate_limit(_user_id uuid, _action_type text, _max_attempts integer, _window_minutes integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  _current_count INTEGER;
  _window_start TIMESTAMP WITH TIME ZONE;
BEGIN
  -- Validate parameters
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required';
  END IF;
  IF _action_type IS NULL OR length(_action_type) = 0 OR length(_action_type) > 100 THEN
    RAISE EXCEPTION 'Invalid action_type';
  END IF;
  IF _max_attempts < 1 OR _max_attempts > 1000 THEN
    RAISE EXCEPTION 'max_attempts must be between 1 and 1000';
  END IF;
  IF _window_minutes < 1 OR _window_minutes > 1440 THEN
    RAISE EXCEPTION 'window_minutes must be between 1 and 1440';
  END IF;

  _window_start := date_trunc('minute', now()) - (EXTRACT(MINUTE FROM now())::INTEGER % _window_minutes) * INTERVAL '1 minute';
  
  SELECT attempt_count INTO _current_count
  FROM public.rate_limits
  WHERE user_id = _user_id
    AND action_type = _action_type
    AND window_start = _window_start;
  
  IF _current_count IS NULL THEN
    INSERT INTO public.rate_limits (user_id, action_type, window_start, attempt_count)
    VALUES (_user_id, _action_type, _window_start, 1)
    ON CONFLICT (user_id, action_type, window_start) DO UPDATE
    SET attempt_count = public.rate_limits.attempt_count + 1;
    RETURN TRUE;
  END IF;
  
  IF _current_count >= _max_attempts THEN
    RETURN FALSE;
  END IF;
  
  UPDATE public.rate_limits
  SET attempt_count = attempt_count + 1
  WHERE user_id = _user_id
    AND action_type = _action_type
    AND window_start = _window_start;
  
  RETURN TRUE;
END;
$$;


--
-- Name: check_withdraw_rate_limit(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_withdraw_rate_limit(p_user_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_count int;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM public.crypto_withdrawals
  WHERE user_id = p_user_id
    AND created_at > now() - interval '1 hour';
  RETURN v_count < 3;
END;
$$;


--
-- Name: claim_daily_bonus(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.claim_daily_bonus() RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user UUID := auth.uid();
  v_today DATE := (now() AT TIME ZONE 'UTC')::date;
  v_last public.daily_bonus_claims%ROWTYPE;
  v_streak INT;
  v_amount NUMERIC;
  v_balance NUMERIC;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT * INTO v_last FROM public.daily_bonus_claims
   WHERE user_id = v_user ORDER BY claim_date DESC LIMIT 1;

  IF FOUND AND v_last.claim_date = v_today THEN
    RETURN json_build_object('success', false, 'message', 'Already claimed today');
  END IF;

  IF v_last.claim_date IS NULL OR v_last.claim_date < v_today - 1 THEN
    v_streak := 1;
  ELSE
    v_streak := v_last.streak_day + 1;
  END IF;

  v_amount := CASE
    WHEN v_streak >= 30 THEN 5.00
    WHEN v_streak >= 7  THEN 1.00
    WHEN v_streak >= 3  THEN 0.25
    ELSE 0.10
  END;

  INSERT INTO public.daily_bonus_claims(user_id, streak_day, amount, claim_date)
  VALUES (v_user, v_streak, v_amount, v_today);

  v_balance := public.update_casino_balance(
    v_user, v_amount, 'bonus', NULL, format('Day %s daily login bonus', v_streak)
  );

  UPDATE public.profiles
     SET daily_streak = v_streak, last_login_at = now()
   WHERE id = v_user;

  RETURN json_build_object('success', true, 'amount', v_amount,
                           'streak', v_streak, 'balance', v_balance);
END $$;


--
-- Name: claim_promotion(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.claim_promotion(p_campaign_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_user uuid := auth.uid(); v_camp public.bonus_campaigns%ROWTYPE; v_claim_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  SELECT * INTO v_camp FROM public.bonus_campaigns WHERE id = p_campaign_id FOR UPDATE;
  IF NOT FOUND OR NOT v_camp.is_active THEN RAISE EXCEPTION 'Promotion not available'; END IF;
  IF v_camp.expiry IS NOT NULL AND v_camp.expiry < now() THEN RAISE EXCEPTION 'Promotion expired'; END IF;
  IF v_camp.claimed_count >= v_camp.max_users THEN RAISE EXCEPTION 'Promotion fully claimed'; END IF;
  IF EXISTS(SELECT 1 FROM public.bonus_claims WHERE user_id = v_user AND campaign_id = p_campaign_id) THEN
    RAISE EXCEPTION 'Already claimed';
  END IF;
  INSERT INTO public.bonus_claims(user_id, campaign_id, amount, wagering_req)
  VALUES (v_user, p_campaign_id, v_camp.amount, v_camp.wagering_req)
  RETURNING id INTO v_claim_id;
  UPDATE public.bonus_campaigns
    SET claimed_count = claimed_count + 1,
        total_given = total_given + v_camp.amount
   WHERE id = p_campaign_id;
  PERFORM public.update_casino_balance(v_user, v_camp.amount, 'bonus', v_claim_id, format('Promotion: %s', v_camp.name));
  RETURN jsonb_build_object('claim_id', v_claim_id, 'amount', v_camp.amount);
END $$;


--
-- Name: cleanup_old_idempotency_keys(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cleanup_old_idempotency_keys() RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  DELETE FROM public.idempotency_keys WHERE created_at < now() - interval '7 days';
$$;


--
-- Name: close_trading_position(uuid, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.close_trading_position(p_position_id uuid, p_exit_price numeric) RETURNS numeric
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user uuid := auth.uid();
  v_pos public.trading_positions%ROWTYPE;
  v_pnl numeric; v_settle numeric; v_status text;
  v_notional numeric; v_fee numeric; v_pct numeric;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_exit_price IS NULL OR p_exit_price <= 0 THEN RAISE EXCEPTION 'Invalid exit price'; END IF;

  SELECT * INTO v_pos FROM public.trading_positions WHERE id = p_position_id AND user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Position not found'; END IF;
  IF v_pos.status <> 'open' THEN RAISE EXCEPTION 'Position already closed'; END IF;

  IF v_pos.position_type = 'long' THEN
    v_pnl := (p_exit_price - v_pos.entry_price) * v_pos.size;
  ELSE
    v_pnl := (v_pos.entry_price - p_exit_price) * v_pos.size;
  END IF;

  v_notional := v_pos.margin * v_pos.leverage;
  SELECT COALESCE(trading_close_pct, 0) INTO v_pct FROM public.platform_fees WHERE id='default';
  v_fee := round((v_notional * COALESCE(v_pct,0))::numeric, 4);

  v_settle := GREATEST(0, v_pos.margin + v_pnl - v_fee);

  IF (v_pos.position_type = 'long' AND p_exit_price <= v_pos.liquidation_price)
     OR (v_pos.position_type = 'short' AND p_exit_price >= v_pos.liquidation_price) THEN
    v_status := 'liquidated';
    v_settle := 0;
    v_pnl := -v_pos.margin;
    v_fee := 0; -- no close fee on liquidation
  ELSE
    v_status := 'closed';
  END IF;

  PERFORM set_config('request.is_settlement', '1', true);
  UPDATE public.trading_positions
     SET status = v_status, closed_at = now(), closed_price = p_exit_price,
         realized_pnl = v_pnl, updated_at = now()
   WHERE id = p_position_id;

  IF v_settle > 0 THEN
    PERFORM public.update_casino_balance(
      v_user, v_settle,
      CASE WHEN v_pnl >= 0 THEN 'trade_win' ELSE 'trade_loss' END,
      p_position_id,
      format('Close %s @ %s pnl %s fee %s', v_pos.symbol, p_exit_price, round(v_pnl,2), v_fee)
    );
  END IF;

  IF v_fee > 0 THEN
    INSERT INTO public.platform_revenue_entries (fee_type, user_id, reference_id, currency, amount)
    VALUES ('trading_close', v_user, p_position_id, 'USDT', v_fee);
  END IF;

  PERFORM public._log_audit(v_user, CASE WHEN v_status='liquidated' THEN 'trade_liquidated' ELSE 'trade_closed' END,
    jsonb_build_object('position_id',p_position_id,'exit',p_exit_price,'pnl',v_pnl,'fee',v_fee,'status',v_status), v_settle);

  RETURN v_pnl;
END $$;


--
-- Name: consume_telegram_link_token(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.consume_telegram_link_token(p_token text, p_chat_id text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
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


--
-- Name: create_payout_request(uuid, text, numeric, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_payout_request(p_user_id uuid, p_method text, p_amount_usd numeric, p_destination jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  v_min numeric;
  v_fee numeric;
  v_net numeric;
  v_balance numeric;
  v_today numeric;
  v_account_age interval;
  v_flag text;
  v_id uuid;
  v_email text;
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'user_id required'; END IF;
  IF p_method NOT IN ('paypal','upi','bank') THEN RAISE EXCEPTION 'Invalid method'; END IF;
  IF p_amount_usd IS NULL OR p_amount_usd <= 0 THEN RAISE EXCEPTION 'Invalid amount'; END IF;
  IF p_destination IS NULL OR jsonb_typeof(p_destination) <> 'object' THEN
    RAISE EXCEPTION 'Invalid destination';
  END IF;

  -- Per-method limits + fees
  IF p_method = 'paypal' THEN
    v_min := 20; v_fee := 0.25;
    v_email := lower(trim(p_destination->>'email'));
    IF v_email IS NULL OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
      RAISE EXCEPTION 'Invalid PayPal email';
    END IF;
    p_destination := jsonb_build_object('email', v_email);
  ELSIF p_method = 'upi' THEN
    v_min := 10; v_fee := 0;
    IF (p_destination->>'upi_id') IS NULL OR (p_destination->>'upi_id') !~ '^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$' THEN
      RAISE EXCEPTION 'Invalid UPI ID';
    END IF;
    p_destination := jsonb_build_object('upi_id', lower(trim(p_destination->>'upi_id')));
  ELSE -- bank
    v_min := 50; v_fee := 2;
    IF (p_destination->>'account_number') IS NULL
       OR (p_destination->>'ifsc') IS NULL
       OR (p_destination->>'account_holder') IS NULL THEN
      RAISE EXCEPTION 'Bank details incomplete';
    END IF;
  END IF;

  IF p_amount_usd < v_min THEN
    RAISE EXCEPTION 'Minimum withdrawal is $%', v_min;
  END IF;
  IF p_amount_usd > 5000 THEN
    RAISE EXCEPTION 'Maximum per request is $5000';
  END IF;

  v_net := round((p_amount_usd - v_fee)::numeric, 2);
  IF v_net <= 0 THEN RAISE EXCEPTION 'Amount too small after fee'; END IF;

  -- Daily cap across all withdrawal types
  SELECT
    COALESCE((SELECT SUM(amount_usd) FROM public.payout_requests
      WHERE user_id = p_user_id
        AND status <> 'rejected' AND status <> 'cancelled'
        AND created_at > now() - interval '24 hours'), 0)
    +
    COALESCE((SELECT SUM(amount) FROM public.crypto_withdrawals
      WHERE user_id = p_user_id
        AND status <> 'rejected'
        AND created_at > now() - interval '24 hours'), 0)
  INTO v_today;
  IF v_today + p_amount_usd > 5000 THEN
    RAISE EXCEPTION 'Daily withdrawal cap of $5000 reached';
  END IF;

  -- Balance check + atomic debit (raises 'Insufficient balance')
  PERFORM public.update_casino_balance(
    p_user_id,
    -p_amount_usd,
    'withdraw',
    NULL,
    format('%s payout request', p_method)
  );

  -- Account-age hold
  SELECT now() - created_at INTO v_account_age
    FROM public.profiles WHERE id = p_user_id;
  IF v_account_age IS NOT NULL AND v_account_age < interval '24 hours' THEN
    v_flag := 'new_account_hold';
  END IF;
  IF p_amount_usd > 1000 THEN
    v_flag := COALESCE(v_flag, '') ||
      CASE WHEN v_flag IS NULL THEN '' ELSE ',' END || 'large_amount';
  END IF;

  INSERT INTO public.payout_requests
    (user_id, method, amount_usd, fee_usd, net_usd, destination, status, flagged_reason)
  VALUES
    (p_user_id, p_method, p_amount_usd, v_fee, v_net, p_destination,
     'pending', v_flag)
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs(user_id, event_type, event_details, amount, source)
  VALUES (p_user_id, 'payout_requested',
    jsonb_build_object('id', v_id, 'method', p_method, 'flag', v_flag),
    p_amount_usd, 'rpc');

  SELECT balance INTO v_balance FROM public.casino_wallets
   WHERE user_id = p_user_id AND currency = 'USDT';

  RETURN jsonb_build_object(
    'id', v_id,
    'status', 'pending',
    'fee', v_fee,
    'net', v_net,
    'flagged_reason', v_flag,
    'balance', v_balance
  );
END;
$_$;


--
-- Name: create_portfolio_withdrawal(text, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_portfolio_withdrawal(p_token_symbol text, p_amount numeric) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user uuid := auth.uid();
  v_updated int;
  v_tx_id uuid;
  v_pending_count int;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Invalid amount'; END IF;

  -- only one pending portfolio withdrawal at a time
  SELECT COUNT(*) INTO v_pending_count
    FROM public.transactions
   WHERE user_id = v_user AND type = 'withdrawal' AND status = 'pending';
  IF v_pending_count > 0 THEN
    RAISE EXCEPTION 'You already have a pending withdrawal';
  END IF;

  UPDATE public.portfolios
     SET amount = amount - p_amount, updated_at = now()
   WHERE user_id = v_user AND token_symbol = p_token_symbol AND amount >= p_amount;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Insufficient balance';
  END IF;

  INSERT INTO public.transactions (user_id, type, from_token, amount, status)
  VALUES (v_user, 'withdrawal', p_token_symbol, p_amount, 'pending')
  RETURNING id INTO v_tx_id;

  RETURN v_tx_id;
END;
$$;


--
-- Name: create_stake_with_validation(numeric, numeric, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_stake_with_validation(_amount numeric, _reward_rate numeric, _auto_compound boolean) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  _user_id uuid;
  _available_balance numeric;
  _stake_id uuid;
BEGIN
  _user_id := auth.uid();
  
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'User must be authenticated';
  END IF;
  
  IF _amount <= 0 OR _amount > 1000000000 THEN
    RAISE EXCEPTION 'Stake amount must be between 0 and 1,000,000,000';
  END IF;

  IF _reward_rate <= 0 OR _reward_rate > 100 THEN
    RAISE EXCEPTION 'Reward rate must be between 0 and 100';
  END IF;
  
  SELECT COALESCE(amount, 0) INTO _available_balance
  FROM public.portfolios
  WHERE user_id = _user_id
    AND token_symbol = 'DXC';
  
  IF _available_balance < _amount THEN
    RAISE EXCEPTION 'Insufficient balance. Available: %, Requested: %', _available_balance, _amount;
  END IF;
  
  INSERT INTO public.stakes (user_id, amount, reward_rate, auto_compound, status)
  VALUES (_user_id, _amount, _reward_rate, _auto_compound, 'active')
  RETURNING id INTO _stake_id;
  
  UPDATE public.portfolios
  SET amount = amount - _amount,
      updated_at = now()
  WHERE user_id = _user_id
    AND token_symbol = 'DXC';
  
  RETURN _stake_id;
END;
$$;


--
-- Name: create_telegram_link_token(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_telegram_link_token() RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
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


--
-- Name: daily_wheel_spin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.daily_wheel_spin() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  uid uuid := auth.uid();
  today date := (now() AT TIME ZONE 'UTC')::date;
  already_spun int;
  roll numeric;
  prize_amount numeric;
  prize_type text;
  new_balance numeric;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'auth required';
  END IF;

  SELECT count(*) INTO already_spun
    FROM public.wheel_spins
    WHERE user_id = uid AND spin_date = today;

  IF already_spun > 0 THEN
    RAISE EXCEPTION 'already_spun_today';
  END IF;

  -- Weighted prize roll (0-100)
  roll := floor(random() * 100);
  IF roll < 40 THEN
    prize_amount := 1;  prize_type := 'usdt';
  ELSIF roll < 70 THEN
    prize_amount := 2;  prize_type := 'usdt';
  ELSIF roll < 88 THEN
    prize_amount := 5;  prize_type := 'usdt';
  ELSIF roll < 97 THEN
    prize_amount := 10; prize_type := 'usdt';
  ELSIF roll < 99 THEN
    prize_amount := 50; prize_type := 'usdt';
  ELSE
    prize_amount := 0;  prize_type := 'bonus_spin';
  END IF;

  INSERT INTO public.wheel_spins(user_id, prize_type, prize_amount, spin_date)
    VALUES (uid, prize_type, prize_amount, today);

  IF prize_amount > 0 THEN
    UPDATE public.casino_wallets
      SET balance = COALESCE(balance, 0) + prize_amount,
          updated_at = now()
      WHERE user_id = uid
      RETURNING balance INTO new_balance;
  END IF;

  RETURN jsonb_build_object(
    'prize_type', prize_type,
    'prize_amount', prize_amount,
    'new_balance', COALESCE(new_balance, 0)
  );
END;
$$;


--
-- Name: decrement_platform_wallet(text, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.decrement_platform_wallet(p_chain text, p_amount numeric) RETURNS numeric
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_new numeric;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid amount';
  END IF;
  UPDATE public.platform_wallets
     SET balance = balance - p_amount, updated_at = now()
   WHERE wallet_type = 'hot' AND chain = p_chain AND balance >= p_amount
   RETURNING balance INTO v_new;
  IF v_new IS NULL THEN
    RAISE EXCEPTION 'Insufficient hot wallet balance for chain %', p_chain;
  END IF;
  RETURN v_new;
END;
$$;


--
-- Name: delete_email(text, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.delete_email(queue_name text, message_id bigint) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  RETURN pgmq.delete(queue_name, message_id);
EXCEPTION WHEN undefined_table THEN
  RETURN FALSE;
END;
$$;


--
-- Name: enforce_fair_seed_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_fair_seed_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.server_seed IS DISTINCT FROM OLD.server_seed THEN
    RAISE EXCEPTION 'Cannot modify server_seed';
  END IF;
  IF NEW.server_seed_hash IS DISTINCT FROM OLD.server_seed_hash THEN
    RAISE EXCEPTION 'Cannot modify server_seed_hash';
  END IF;
  IF NEW.nonce IS DISTINCT FROM OLD.nonce THEN
    RAISE EXCEPTION 'Cannot modify nonce';
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    RAISE EXCEPTION 'Cannot modify is_active';
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Cannot modify user_id';
  END IF;
  IF NEW.revealed_at IS DISTINCT FROM OLD.revealed_at THEN
    RAISE EXCEPTION 'Cannot modify revealed_at';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: enqueue_email(text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enqueue_email(queue_name text, payload jsonb) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  RETURN pgmq.send(queue_name, payload);
EXCEPTION WHEN undefined_table THEN
  PERFORM pgmq.create(queue_name);
  RETURN pgmq.send(queue_name, payload);
END;
$$;


--
-- Name: ensure_user_setup(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ensure_user_setup(p_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  INSERT INTO public.casino_wallets (user_id, currency, balance)
  VALUES (p_user_id, 'USDT', 0)
  ON CONFLICT (user_id, currency) DO NOTHING;

  INSERT INTO public.user_rate_limits (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;
END;
$$;


--
-- Name: find_recent_paypal_intent(uuid, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.find_recent_paypal_intent(p_user_id uuid, p_amount numeric) RETURNS TABLE(id uuid, paypal_order_id text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT i.id, i.paypal_order_id
  FROM public.paypal_payment_intents i
  WHERE i.user_id = p_user_id
    AND i.status = 'created'
    AND i.amount_usd = p_amount
    AND i.paypal_order_id IS NOT NULL
    AND i.created_at > now() - interval '90 seconds'
  ORDER BY i.created_at DESC
  LIMIT 1;
$$;


--
-- Name: gen_tx_code(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gen_tx_code() RETURNS text
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  v_alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_rand  text := '';
  i       int;
BEGIN
  FOR i IN 1..8 LOOP
    v_rand := v_rand || substr(v_alpha, floor(random() * 32)::int + 1, 1);
  END LOOP;
  RETURN 'DTX-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || v_rand;
END;
$$;


--
-- Name: get_active_game_session(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_active_game_session(p_session_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_result jsonb;
BEGIN
  SELECT jsonb_build_object(
    'id', gs.id,
    'game_type', gs.game_type,
    'status', gs.status,
    'bet_amount', gs.bet_amount,
    'server_seed_hash', gs.server_seed_hash,
    'client_seed', gs.client_seed,
    'nonce', gs.nonce,
    'multiplier', gs.multiplier,
    'payout', gs.payout,
    'profit', gs.profit,
    'game_data', gs.game_data,
    'created_at', gs.created_at,
    'completed_at', gs.completed_at
  ) INTO v_result
  FROM public.game_sessions gs
  WHERE gs.id = p_session_id
    AND gs.user_id = auth.uid()
    AND gs.status = 'active';
    
  RETURN v_result;
END;
$$;


--
-- Name: get_active_seed_info(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_active_seed_info(p_user_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF p_user_id != auth.uid() THEN
    RETURN NULL;
  END IF;
  
  SELECT jsonb_build_object(
    'id', fs.id,
    'server_seed_hash', fs.server_seed_hash,
    'client_seed', fs.client_seed,
    'nonce', fs.nonce,
    'created_at', fs.created_at
  ) INTO v_result
  FROM public.fair_seeds fs
  WHERE fs.user_id = p_user_id
    AND fs.is_active = true
  LIMIT 1;
    
  RETURN v_result;
END;
$$;


--
-- Name: get_casino_stats(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_casino_stats() RETURNS TABLE(total_bets bigint, total_wagered numeric, biggest_win numeric, active_players bigint)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  RETURN QUERY
  SELECT
    (SELECT COUNT(*) FROM public.casino_bets)::bigint,
    COALESCE((SELECT SUM(cw.total_wagered) FROM public.casino_wallets cw), 0),
    COALESCE((SELECT MAX(cb.payout) FROM public.casino_bets cb WHERE cb.is_win = true), 0),
    (SELECT COUNT(DISTINCT cb2.user_id) FROM public.casino_bets cb2 
     WHERE cb2.created_at > now() - interval '24 hours')::bigint;
END;
$$;


--
-- Name: get_crash_rounds_safe(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_crash_rounds_safe(p_limit integer DEFAULT 20) RETURNS TABLE(id uuid, round_number integer, server_seed_hash text, status text, started_at timestamp with time zone, crashed_at timestamp with time zone, crash_point numeric, server_seed text, created_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF p_limit < 1 OR p_limit > 100 THEN
    p_limit := 20;
  END IF;

  RETURN QUERY
  SELECT
    cr.id,
    cr.round_number,
    cr.server_seed_hash,
    cr.status,
    cr.started_at,
    cr.crashed_at,
    CASE WHEN cr.status = 'crashed' THEN cr.crash_point ELSE NULL END AS crash_point,
    CASE WHEN cr.status = 'crashed' THEN cr.server_seed ELSE NULL END AS server_seed,
    cr.created_at
  FROM public.crash_rounds cr
  ORDER BY cr.created_at DESC
  LIMIT p_limit;
END;
$$;


--
-- Name: get_leaderboard(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_leaderboard(p_limit integer DEFAULT 50) RETURNS TABLE(rank bigint, display_name text, avatar_url text, total_won numeric, total_wagered numeric, total_bets bigint, win_rate numeric)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  RETURN QUERY
  SELECT
    ROW_NUMBER() OVER (ORDER BY cw.total_won DESC NULLS LAST) as rank,
    COALESCE(
      LEFT(p.full_name, 1) || '***' || RIGHT(p.full_name, 1),
      LEFT(p.email, 2) || '***'
    ) as display_name,
    p.avatar_url,
    COALESCE(cw.total_won, 0) as total_won,
    COALESCE(cw.total_wagered, 0) as total_wagered,
    (SELECT COUNT(*) FROM public.casino_bets cb WHERE cb.user_id = cw.user_id) as total_bets,
    CASE 
      WHEN (SELECT COUNT(*) FROM public.casino_bets cb WHERE cb.user_id = cw.user_id) > 0
      THEN ROUND(
        (SELECT COUNT(*)::numeric FROM public.casino_bets cb WHERE cb.user_id = cw.user_id AND cb.is_win = true) /
        (SELECT COUNT(*)::numeric FROM public.casino_bets cb WHERE cb.user_id = cw.user_id) * 100, 1
      )
      ELSE 0
    END as win_rate
  FROM public.casino_wallets cw
  LEFT JOIN public.profiles p ON p.id = cw.user_id
  WHERE cw.total_won > 0
  ORDER BY cw.total_won DESC NULLS LAST
  LIMIT LEAST(p_limit, 100);
END;
$$;


--
-- Name: get_monthly_leaderboard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_monthly_leaderboard() RETURNS TABLE(rank bigint, user_id uuid, display_name text, avatar_url text, total_wagered numeric, total_profit numeric, bet_count bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  WITH agg AS (
    SELECT b.user_id,
           COALESCE(SUM(b.bet_amount),0)::numeric AS total_wagered,
           COALESCE(SUM(b.profit),0)::numeric    AS total_profit,
           COUNT(*)::bigint                       AS bet_count
    FROM public.casino_bets b
    WHERE b.created_at >= date_trunc('month', now() AT TIME ZONE 'UTC')
    GROUP BY b.user_id
  )
  SELECT ROW_NUMBER() OVER (ORDER BY a.total_wagered DESC) AS rank,
         a.user_id,
         COALESCE(p.full_name, 'Player') AS display_name,
         p.avatar_url,
         a.total_wagered, a.total_profit, a.bet_count
  FROM agg a
  LEFT JOIN public.profiles p ON p.id = a.user_id
  ORDER BY a.total_wagered DESC
  LIMIT 20;
$$;


--
-- Name: get_my_audit_log(integer, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_my_audit_log(p_limit integer DEFAULT 100, p_event_types text[] DEFAULT NULL::text[]) RETURNS TABLE(id uuid, event_type text, event_details jsonb, amount numeric, ip_address text, user_agent text, created_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 500 THEN p_limit := 100; END IF;

  RETURN QUERY
  SELECT al.id, al.event_type, al.event_details, al.amount, al.ip_address, al.user_agent, al.created_at
  FROM public.audit_logs al
  WHERE al.user_id = auth.uid()
    AND al.event_type NOT IN ('admin_action')
    AND (p_event_types IS NULL OR al.event_type = ANY(p_event_types))
  ORDER BY al.created_at DESC
  LIMIT p_limit;
END $$;


--
-- Name: get_my_leaderboard_rank(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_my_leaderboard_rank(_scope text DEFAULT 'weekly'::text) RETURNS TABLE(rank bigint, total_wagered numeric, total_profit numeric, bet_count bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  _from timestamptz;
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN RETURN; END IF;
  IF _scope = 'monthly' THEN
    _from := date_trunc('month', now() AT TIME ZONE 'UTC');
  ELSE
    _from := date_trunc('week', now() AT TIME ZONE 'UTC');
  END IF;
  RETURN QUERY
  WITH agg AS (
    SELECT b.user_id,
           COALESCE(SUM(b.bet_amount),0)::numeric AS total_wagered,
           COALESCE(SUM(b.profit),0)::numeric    AS total_profit,
           COUNT(*)::bigint                       AS bet_count
    FROM public.casino_bets b
    WHERE b.created_at >= _from
    GROUP BY b.user_id
  ), ranked AS (
    SELECT a.*, ROW_NUMBER() OVER (ORDER BY a.total_wagered DESC) AS rnk
    FROM agg a
  )
  SELECT r.rnk AS rank, r.total_wagered, r.total_profit, r.bet_count
  FROM ranked r WHERE r.user_id = _uid;
END;
$$;


--
-- Name: casino_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_settings (
    user_id uuid NOT NULL,
    daily_deposit_limit numeric,
    daily_loss_limit numeric,
    session_time_limit integer,
    self_excluded_until timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: get_my_rg_settings(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_my_rg_settings() RETURNS public.casino_settings
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT * FROM public.casino_settings WHERE user_id = auth.uid();
$$;


--
-- Name: get_platform_deposit_addresses(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_platform_deposit_addresses() RETURNS TABLE(chain text, address text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT pw.chain, pw.wallet_address
  FROM public.platform_wallets pw
  WHERE pw.wallet_type = 'hot'
    AND pw.wallet_address IS NOT NULL
    AND length(pw.wallet_address) > 0;
$$;


--
-- Name: get_platform_hot_address(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_platform_hot_address(p_chain text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT wallet_address
  FROM public.platform_wallets
  WHERE chain = p_chain
    AND wallet_type = 'hot'
    AND wallet_address IS NOT NULL
    AND wallet_address <> ''
  LIMIT 1;
$$;


--
-- Name: get_public_casino_config(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_public_casino_config() RETURNS TABLE(game_enabled_coinflip boolean, game_enabled_crash boolean, game_enabled_dice boolean, game_enabled_hilo boolean, game_enabled_keno boolean, game_enabled_limbo boolean, game_enabled_mines boolean, game_enabled_plinko boolean, game_enabled_wheel boolean, min_bet numeric, max_bet numeric, maintenance_mode boolean, platform_upi_id text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT
    game_enabled_coinflip, game_enabled_crash, game_enabled_dice,
    game_enabled_hilo, game_enabled_keno, game_enabled_limbo,
    game_enabled_mines, game_enabled_plinko, game_enabled_wheel,
    min_bet, max_bet, maintenance_mode,
    COALESCE(platform_upi_id,'') AS platform_upi_id
  FROM public.admin_casino_config
  WHERE id = 'default'
  LIMIT 1;
$$;


--
-- Name: platform_fees; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_fees (
    id text DEFAULT 'default'::text NOT NULL,
    withdrawal_flat numeric DEFAULT 1 NOT NULL,
    withdrawal_pct numeric DEFAULT 0.005 NOT NULL,
    sports_bet_pct numeric DEFAULT 0.02 NOT NULL,
    trading_open_pct numeric DEFAULT 0.001 NOT NULL,
    trading_close_pct numeric DEFAULT 0.001 NOT NULL,
    deposit_pct numeric DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid
);


--
-- Name: get_public_fees(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_public_fees() RETURNS public.platform_fees
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT * FROM public.platform_fees WHERE id = 'default' LIMIT 1;
$$;


--
-- Name: get_recent_jackpot_wins(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_recent_jackpot_wins(p_limit integer DEFAULT 10) RETURNS TABLE(id uuid, anonymous_id text, tier text, amount numeric, game_type text, created_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF p_limit < 1 OR p_limit > 50 THEN
    p_limit := 10;
  END IF;
  
  RETURN QUERY
  SELECT
    jw.id,
    SUBSTRING(jw.user_id::text, 1, 8) || '...' AS anonymous_id,
    jw.tier,
    jw.amount,
    jw.game_type,
    jw.created_at
  FROM public.jackpot_wins jw
  ORDER BY jw.created_at DESC
  LIMIT p_limit;
END;
$$;


--
-- Name: get_referral_stats(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_referral_stats() RETURNS json
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user UUID := auth.uid();
  v_code TEXT;
  v_total INT;
  v_rewarded INT;
  v_pending INT;
  v_earned NUMERIC;
  v_pending_amt NUMERIC;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  SELECT referral_code INTO v_code FROM public.profiles WHERE id = v_user;

  SELECT COUNT(*),
         COUNT(*) FILTER (WHERE status='rewarded'),
         COUNT(*) FILTER (WHERE status='pending'),
         COALESCE(SUM(referrer_bonus) FILTER (WHERE status='rewarded'),0),
         COALESCE(SUM(referrer_bonus) FILTER (WHERE status='pending'),0)
    INTO v_total, v_rewarded, v_pending, v_earned, v_pending_amt
    FROM public.referrals WHERE referrer_id = v_user;

  RETURN json_build_object(
    'referral_code', v_code,
    'referral_url', 'https://dreamcoin74.com/?ref=' || COALESCE(v_code,''),
    'total_referred', v_total,
    'rewarded', v_rewarded,
    'pending', v_pending,
    'total_earned', v_earned,
    'pending_rewards', v_pending_amt
  );
END $$;


--
-- Name: get_system_config(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_system_config(p_key text) RETURNS numeric
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT value FROM public.system_config WHERE key = p_key;
$$;


--
-- Name: get_user_vip_stats(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_user_vip_stats(_user_id uuid) RETURNS TABLE(total_wagered numeric, total_bets bigint, total_profit numeric, member_since timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT
    COALESCE(SUM(b.bet_amount), 0)::numeric AS total_wagered,
    COUNT(b.*)::bigint AS total_bets,
    COALESCE(SUM(b.profit), 0)::numeric AS total_profit,
    (SELECT created_at FROM public.profiles WHERE id = _user_id) AS member_since
  FROM public.casino_bets b
  WHERE b.user_id = _user_id;
$$;


--
-- Name: get_user_withdrawal_summary(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_user_withdrawal_summary() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user uuid := auth.uid();
  v_today numeric;
  v_balance numeric;
  v_recent jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT
    COALESCE((SELECT SUM(amount_usd) FROM public.payout_requests
      WHERE user_id = v_user AND status <> 'rejected' AND status <> 'cancelled'
        AND created_at > now() - interval '24 hours'), 0)
    +
    COALESCE((SELECT SUM(amount) FROM public.crypto_withdrawals
      WHERE user_id = v_user AND status <> 'rejected'
        AND created_at > now() - interval '24 hours'), 0)
  INTO v_today;

  SELECT balance INTO v_balance FROM public.casino_wallets
   WHERE user_id = v_user AND currency = 'USDT';

  SELECT jsonb_agg(row_to_json(r) ORDER BY created_at DESC)
  INTO v_recent
  FROM (
    SELECT id, 'crypto'::text AS method, chain AS detail,
           amount AS amount_usd, fee, net_amount AS net_usd,
           status, tx_hash AS tx_reference, created_at
    FROM public.crypto_withdrawals WHERE user_id = v_user
    UNION ALL
    SELECT id, method, COALESCE(destination->>'email',
                                destination->>'upi_id',
                                destination->>'account_number') AS detail,
           amount_usd, fee_usd AS fee, net_usd,
           status, tx_reference, created_at
    FROM public.payout_requests WHERE user_id = v_user
    ORDER BY created_at DESC
    LIMIT 20
  ) r;

  RETURN jsonb_build_object(
    'balance', COALESCE(v_balance, 0),
    'daily_used', v_today,
    'daily_cap', 5000,
    'remaining', GREATEST(0, 5000 - v_today),
    'recent', COALESCE(v_recent, '[]'::jsonb)
  );
END;
$$;


--
-- Name: get_weekly_leaderboard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_weekly_leaderboard() RETURNS TABLE(rank bigint, user_id uuid, display_name text, avatar_url text, total_wagered numeric, total_profit numeric, bet_count bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT
    ROW_NUMBER() OVER (ORDER BY SUM(b.bet_amount) DESC) AS rank,
    b.user_id,
    COALESCE(NULLIF(p.full_name, ''), 'Player ' || SUBSTRING(b.user_id::text, 1, 6)) AS display_name,
    p.avatar_url,
    SUM(b.bet_amount)::numeric AS total_wagered,
    SUM(COALESCE(b.profit, 0))::numeric AS total_profit,
    COUNT(*)::bigint AS bet_count
  FROM public.casino_bets b
  LEFT JOIN public.profiles p ON p.id = b.user_id
  WHERE b.created_at >= (now() - interval '7 days')
  GROUP BY b.user_id, p.full_name, p.avatar_url
  ORDER BY total_wagered DESC
  LIMIT 20;
$$;


--
-- Name: handle_new_user(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', '')
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.casino_wallets (user_id, currency, balance)
  VALUES (NEW.id, 'USDT', 0)
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;


--
-- Name: handle_new_user_referral(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_new_user_referral() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_code TEXT;
  v_ref UUID;
BEGIN
  v_code := upper(coalesce(NEW.raw_user_meta_data->>'ref_code', ''));
  IF v_code = '' THEN RETURN NEW; END IF;
  SELECT id INTO v_ref FROM public.profiles WHERE referral_code = v_code AND id <> NEW.id;
  IF v_ref IS NULL THEN RETURN NEW; END IF;
  UPDATE public.profiles SET referred_by = v_ref WHERE id = NEW.id;
  INSERT INTO public.referrals (referrer_id, referee_id)
  VALUES (v_ref, NEW.id) ON CONFLICT (referee_id) DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END $$;


--
-- Name: handle_new_user_role(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_new_user_role() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'user')
  ON CONFLICT (user_id, role) DO NOTHING;
  RETURN NEW;
END;
$$;


--
-- Name: handle_new_wallet(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_new_wallet() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  INSERT INTO public.wallets (user_id, balance)
  VALUES (NEW.id, 0);
  RETURN NEW;
END;
$$;


--
-- Name: handle_two_factor_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_two_factor_updated_at() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


--
-- Name: handle_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_updated_at() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;


--
-- Name: has_role(uuid, public.app_role); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role = _role
  )
$$;


--
-- Name: increment_jackpots(numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.increment_jackpots(p_bet_amount numeric) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  UPDATE public.jackpots
  SET amount = amount + (p_bet_amount * contribution_rate),
      updated_at = now();
END;
$$;


--
-- Name: list_promotions_with_status(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.list_promotions_with_status() RETURNS TABLE(id uuid, name text, amount numeric, wagering_req numeric, expiry timestamp with time zone, max_users integer, claimed_count integer, is_active boolean, my_claim_id uuid, my_status text, my_wagered numeric)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT bc.id, bc.name, bc.amount, bc.wagering_req, bc.expiry,
         bc.max_users, bc.claimed_count, bc.is_active,
         cl.id, cl.status, cl.wagered_so_far
  FROM public.bonus_campaigns bc
  LEFT JOIN public.bonus_claims cl
    ON cl.campaign_id = bc.id AND cl.user_id = auth.uid()
  WHERE bc.is_active = true
  ORDER BY bc.created_at DESC;
$$;


--
-- Name: list_telegram_recipients(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.list_telegram_recipients(p_target_user_id uuid) RETURNS TABLE(user_id uuid, chat_id text)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT id, telegram_chat_id
    FROM public.profiles
   WHERE telegram_chat_id IS NOT NULL
     AND telegram_notifications_enabled = true
     AND (p_target_user_id IS NULL OR id = p_target_user_id);
$$;


--
-- Name: log_admin_financial_action(text, uuid, text, jsonb, jsonb, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.log_admin_financial_action(p_action text, p_target_user_id uuid, p_target_ref text, p_before jsonb, p_after jsonb, p_reason text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  INSERT INTO public.admin_financial_actions(
    admin_id, action, target_user_id, target_ref, before_state, after_state, reason
  ) VALUES (
    auth.uid(), p_action, p_target_user_id, p_target_ref, p_before, p_after, p_reason
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;


--
-- Name: log_audit_event(uuid, text, jsonb, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.log_audit_event(_user_id uuid, _event_type text, _event_details jsonb DEFAULT NULL::jsonb, _ip_address text DEFAULT NULL::text, _user_agent text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  _log_id UUID;
BEGIN
  -- Validate parameters
  IF _event_type IS NULL OR length(_event_type) = 0 OR length(_event_type) > 200 THEN
    RAISE EXCEPTION 'event_type must be between 1 and 200 characters';
  END IF;
  IF _event_details IS NOT NULL AND length(_event_details::text) > 10000 THEN
    RAISE EXCEPTION 'event_details too large';
  END IF;

  INSERT INTO public.audit_logs (user_id, event_type, event_details, ip_address, user_agent)
  VALUES (_user_id, _event_type, _event_details, _ip_address, _user_agent)
  RETURNING id INTO _log_id;
  
  RETURN _log_id;
END;
$$;


--
-- Name: mark_notification_read(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mark_notification_read(p_notification_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  INSERT INTO public.notification_reads(user_id, notification_id)
  VALUES (auth.uid(), p_notification_id)
  ON CONFLICT DO NOTHING;
END;
$$;


--
-- Name: mark_paypal_intent_failed(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mark_paypal_intent_failed(p_order_id text, p_reason text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  UPDATE public.paypal_payment_intents
     SET status = CASE WHEN credited THEN status ELSE 'failed' END,
         last_error = p_reason,
         updated_at = now()
   WHERE paypal_order_id = p_order_id;
$$;


--
-- Name: move_to_dlq(text, text, bigint, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.move_to_dlq(source_queue text, dlq_name text, message_id bigint, payload jsonb) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE new_id BIGINT;
BEGIN
  SELECT pgmq.send(dlq_name, payload) INTO new_id;
  PERFORM pgmq.delete(source_queue, message_id);
  RETURN new_id;
EXCEPTION WHEN undefined_table THEN
  BEGIN
    PERFORM pgmq.create(dlq_name);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  SELECT pgmq.send(dlq_name, payload) INTO new_id;
  BEGIN
    PERFORM pgmq.delete(source_queue, message_id);
  EXCEPTION WHEN undefined_table THEN
    NULL;
  END;
  RETURN new_id;
END;
$$;


--
-- Name: nextval_user_wallet_index(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.nextval_user_wallet_index() RETURNS bigint
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT nextval('public.user_wallet_index_seq');
$$;


--
-- Name: open_trading_position(text, text, numeric, integer, numeric, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.open_trading_position(p_symbol text, p_position_type text, p_margin numeric, p_leverage integer, p_entry_price numeric, p_take_profit numeric DEFAULT NULL::numeric, p_stop_loss numeric DEFAULT NULL::numeric) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user uuid := auth.uid();
  v_size numeric; v_liq numeric; v_position_id uuid; v_open_count int;
  v_notional numeric; v_fee numeric; v_pct numeric;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_position_type NOT IN ('long','short') THEN RAISE EXCEPTION 'Invalid side'; END IF;
  IF p_leverage NOT IN (1,2,5,10) THEN RAISE EXCEPTION 'Leverage must be 1, 2, 5 or 10'; END IF;
  IF p_margin IS NULL OR p_margin < 1 OR p_margin > 100000 THEN RAISE EXCEPTION 'Margin must be between 1 and 100,000'; END IF;
  IF p_entry_price IS NULL OR p_entry_price <= 0 THEN RAISE EXCEPTION 'Invalid entry price'; END IF;
  IF p_symbol NOT IN ('BTCUSD','ETHUSD','BNBUSD','SOLUSD','XRPUSD','ADAUSD','DOGEUSD','TRXUSD') THEN
    RAISE EXCEPTION 'Unsupported symbol'; END IF;

  SELECT COUNT(*) INTO v_open_count FROM public.trading_positions WHERE user_id = v_user AND status = 'open';
  IF v_open_count >= 10 THEN RAISE EXCEPTION 'Maximum 10 open positions'; END IF;

  IF p_position_type = 'long' THEN
    IF p_take_profit IS NOT NULL AND p_take_profit <= p_entry_price THEN RAISE EXCEPTION 'TP must be above entry for longs'; END IF;
    IF p_stop_loss IS NOT NULL AND p_stop_loss >= p_entry_price THEN RAISE EXCEPTION 'SL must be below entry for longs'; END IF;
    v_liq := p_entry_price * (1 - 0.9 / p_leverage);
  ELSE
    IF p_take_profit IS NOT NULL AND p_take_profit >= p_entry_price THEN RAISE EXCEPTION 'TP must be below entry for shorts'; END IF;
    IF p_stop_loss IS NOT NULL AND p_stop_loss <= p_entry_price THEN RAISE EXCEPTION 'SL must be above entry for shorts'; END IF;
    v_liq := p_entry_price * (1 + 0.9 / p_leverage);
  END IF;

  v_size := (p_margin * p_leverage) / p_entry_price;
  v_notional := p_margin * p_leverage;

  SELECT COALESCE(trading_open_pct, 0) INTO v_pct FROM public.platform_fees WHERE id='default';
  v_fee := round((v_notional * COALESCE(v_pct,0))::numeric, 4);

  PERFORM public.update_casino_balance(
    v_user, -(p_margin + v_fee), 'trade_open', NULL,
    format('Open %s %sx %s @ %s (fee %s)', p_position_type, p_leverage, p_symbol, p_entry_price, v_fee)
  );

  IF v_fee > 0 THEN
    INSERT INTO public.platform_revenue_entries (fee_type, user_id, currency, amount)
    VALUES ('trading_open', v_user, 'USDT', v_fee);
  END IF;

  INSERT INTO public.trading_positions (
    user_id, symbol, position_type, size, entry_price, leverage, margin,
    liquidation_price, status, take_profit, stop_loss
  ) VALUES (
    v_user, p_symbol, p_position_type, v_size, p_entry_price, p_leverage, p_margin,
    v_liq, 'open', p_take_profit, p_stop_loss
  ) RETURNING id INTO v_position_id;

  PERFORM public._log_audit(v_user, 'trade_opened',
    jsonb_build_object('position_id',v_position_id,'symbol',p_symbol,'side',p_position_type,'leverage',p_leverage,'entry',p_entry_price,'fee',v_fee), p_margin);

  RETURN v_position_id;
END $$;


--
-- Name: place_sports_bet(uuid, text, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.place_sports_bet(p_fixture_id uuid, p_selection text, p_stake numeric) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  v_user uuid := auth.uid();
  v_fix public.sports_fixtures%ROWTYPE;
  v_odds numeric; v_payout numeric; v_bet_id uuid;
  v_fee numeric; v_pct numeric;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_selection NOT IN ('home','draw','away') THEN RAISE EXCEPTION 'Invalid selection'; END IF;
  IF p_stake IS NULL OR p_stake < 1 OR p_stake > 10000 THEN RAISE EXCEPTION 'Stake must be between $1 and $10,000'; END IF;

  SELECT * INTO v_fix FROM public.sports_fixtures WHERE id = p_fixture_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fixture not found'; END IF;
  IF v_fix.status <> 'scheduled' THEN RAISE EXCEPTION 'Betting closed for this fixture'; END IF;
  IF v_fix.start_time <= now() THEN RAISE EXCEPTION 'Match has already started'; END IF;

  v_odds := CASE p_selection WHEN 'home' THEN v_fix.home_odds WHEN 'away' THEN v_fix.away_odds ELSE v_fix.draw_odds END;
  IF v_odds IS NULL OR v_odds <= 1 THEN RAISE EXCEPTION 'Selection unavailable'; END IF;
  v_payout := round((p_stake * v_odds)::numeric, 2);

  SELECT COALESCE(sports_bet_pct, 0) INTO v_pct FROM public.platform_fees WHERE id='default';
  v_fee := round((p_stake * COALESCE(v_pct,0))::numeric, 4);

  PERFORM public.update_casino_balance(
    v_user, -(p_stake + v_fee), 'sports_bet', NULL,
    format('%s vs %s · %s @ %s (fee %s)', v_fix.home_team, v_fix.away_team, p_selection, v_odds, v_fee)
  );

  IF v_fee > 0 THEN
    INSERT INTO public.platform_revenue_entries (fee_type, user_id, currency, amount)
    VALUES ('sports_bet', v_user, 'USDT', v_fee);
  END IF;

  INSERT INTO public.sports_bets (user_id, fixture_id, selection, stake, odds_at_bet, potential_payout)
  VALUES (v_user, p_fixture_id, p_selection, p_stake, v_odds, v_payout)
  RETURNING id INTO v_bet_id;

  PERFORM public._log_audit(v_user, 'sports_bet_placed',
    jsonb_build_object('bet_id',v_bet_id,'fixture_id',p_fixture_id,'selection',p_selection,'odds',v_odds,'fee',v_fee), p_stake);

  RETURN v_bet_id;
END $_$;


--
-- Name: prevent_last_admin_deletion(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.prevent_last_admin_deletion() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF OLD.role = 'admin' THEN
    IF (SELECT COUNT(*) FROM public.user_roles WHERE role = 'admin' AND id != OLD.id) = 0 THEN
      RAISE EXCEPTION 'Cannot remove the last admin';
    END IF;
  END IF;
  RETURN OLD;
END;
$$;


--
-- Name: process_paypal_webhook_capture(text, text, text, numeric, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.process_paypal_webhook_capture(p_capture_id text, p_order_id text, p_payer_email text, p_amount_usd numeric, p_raw jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user uuid;
  v_credit jsonb;
BEGIN
  IF p_capture_id IS NULL OR p_amount_usd IS NULL OR p_amount_usd <= 0 THEN
    RAISE EXCEPTION 'Invalid webhook payload';
  END IF;

  IF EXISTS (SELECT 1 FROM public.paypal_payment_intents WHERE capture_id = p_capture_id AND credited)
     OR EXISTS (SELECT 1 FROM public.paypal_unmatched_payments WHERE paypal_capture_id = p_capture_id)
  THEN
    RETURN jsonb_build_object('status','duplicate');
  END IF;

  IF p_payer_email IS NOT NULL THEN
    SELECT id INTO v_user FROM public.profiles
     WHERE lower(email) = lower(p_payer_email)
     LIMIT 1;
  END IF;

  IF v_user IS NOT NULL THEN
    v_credit := public.record_paypal_capture(
      v_user,
      COALESCE(p_order_id, 'webhook_' || p_capture_id),
      p_amount_usd,
      p_capture_id
    );
    INSERT INTO public.audit_logs(user_id, event_type, event_details, amount, source)
    VALUES (v_user, 'paypal_webhook_credited',
      jsonb_build_object('capture_id', p_capture_id, 'order_id', p_order_id, 'payer_email', p_payer_email),
      p_amount_usd, 'webhook');
    RETURN jsonb_build_object('status','credited','credit',v_credit);
  END IF;

  INSERT INTO public.paypal_unmatched_payments
    (paypal_capture_id, paypal_order_id, payer_email, amount_usd, raw_event)
  VALUES (p_capture_id, p_order_id, p_payer_email, p_amount_usd, p_raw);

  INSERT INTO public.audit_logs(user_id, event_type, event_details, amount, source)
  VALUES (NULL, 'paypal_webhook_unmatched',
    jsonb_build_object('capture_id', p_capture_id, 'payer_email', p_payer_email),
    p_amount_usd, 'webhook');

  RETURN jsonb_build_object('status','unmatched');
END;
$$;


--
-- Name: qualify_referral(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.qualify_referral(p_referee_id uuid) RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  v public.referrals%ROWTYPE;
  v_deposited NUMERIC;
BEGIN
  IF p_referee_id IS NULL THEN
    p_referee_id := auth.uid();
  END IF;
  IF p_referee_id IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT * INTO v FROM public.referrals
   WHERE referee_id = p_referee_id AND status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'No pending referral');
  END IF;

  SELECT COALESCE(total_deposited,0) INTO v_deposited
    FROM public.casino_wallets WHERE user_id = p_referee_id AND currency='USDT';
  IF COALESCE(v_deposited,0) < 10 THEN
    RETURN json_build_object('success', false, 'message', 'Deposit threshold not met', 'deposited', v_deposited);
  END IF;

  PERFORM public.update_casino_balance(
    v.referrer_id, v.referrer_bonus, 'bonus', v.id,
    'Referral reward: friend made first deposit');
  PERFORM public.update_casino_balance(
    v.referee_id, v.referee_bonus, 'bonus', v.id,
    'Welcome referral bonus');

  UPDATE public.referrals
     SET status='rewarded', qualified_at=now(), rewarded_at=now()
   WHERE id = v.id;

  INSERT INTO public.notifications(user_id, title, body, level)
  VALUES
    (v.referrer_id, '🎉 Referral Bonus!',
     format('Your friend just made their first deposit. $%s USDT added to your wallet.', v.referrer_bonus), 'success'),
    (v.referee_id, '🎁 Welcome Bonus!',
     format('$%s USDT referral bonus added to your wallet!', v.referee_bonus), 'success');

  RETURN json_build_object(
    'success', true,
    'referrer_id', v.referrer_id,
    'referee_id', v.referee_id,
    'referrer_bonus', v.referrer_bonus,
    'referee_bonus', v.referee_bonus);
END $_$;


--
-- Name: razorpay_claim_credit(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.razorpay_claim_credit(p_razorpay_order_id text) RETURNS TABLE(id uuid, user_id uuid, amount_usdt numeric, amount_inr numeric)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  RETURN QUERY
  UPDATE public.razorpay_orders ro
     SET credited = true,
         credited_at = now()
   WHERE ro.razorpay_order_id = p_razorpay_order_id
     AND ro.credited = false
  RETURNING ro.id, ro.user_id, ro.amount_usdt, ro.amount_inr;
END;
$$;


--
-- Name: read_email_batch(text, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.read_email_batch(queue_name text, batch_size integer, vt integer) RETURNS TABLE(msg_id bigint, read_ct integer, message jsonb)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  RETURN QUERY SELECT r.msg_id, r.read_ct, r.message FROM pgmq.read(queue_name, vt, batch_size) r;
EXCEPTION WHEN undefined_table THEN
  PERFORM pgmq.create(queue_name);
  RETURN;
END;
$$;


--
-- Name: record_paypal_capture(uuid, text, numeric, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.record_paypal_capture(p_user_id uuid, p_order_id text, p_amount_usd numeric, p_capture_id text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_intent public.paypal_payment_intents%ROWTYPE;
  v_balance numeric;
  v_credit numeric;
BEGIN
  IF p_user_id IS NULL OR p_order_id IS NULL OR p_amount_usd IS NULL OR p_amount_usd <= 0 THEN
    RAISE EXCEPTION 'Invalid capture parameters';
  END IF;

  -- Lock or create the intent atomically.
  INSERT INTO public.paypal_payment_intents (user_id, amount_usd, paypal_order_id, status)
  VALUES (p_user_id, p_amount_usd, p_order_id, 'created')
  ON CONFLICT (paypal_order_id) DO NOTHING;

  SELECT * INTO v_intent
  FROM public.paypal_payment_intents
  WHERE paypal_order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Intent not found after upsert';
  END IF;

  IF v_intent.user_id <> p_user_id THEN
    RAISE EXCEPTION 'Order does not belong to user';
  END IF;

  -- Already credited? Short-circuit (idempotent).
  IF v_intent.credited = true THEN
    SELECT balance INTO v_balance FROM public.casino_wallets
      WHERE user_id = p_user_id AND currency = 'USDT';
    RETURN jsonb_build_object(
      'already_credited', true,
      'credited', v_intent.captured_amount,
      'balance', v_balance
    );
  END IF;

  v_credit := round(p_amount_usd::numeric, 2); -- USD->USDT 1:1

  -- Credit wallet (raises on insufficient — not possible for a deposit, but safe).
  v_balance := public.update_casino_balance(
    p_user_id,
    v_credit,
    'deposit',
    NULL,
    format('PayPal deposit %s', p_order_id)
  );

  UPDATE public.paypal_payment_intents
     SET status = 'captured',
         captured_amount = v_credit,
         capture_id = p_capture_id,
         credited = true,
         updated_at = now()
   WHERE id = v_intent.id;

  RETURN jsonb_build_object(
    'already_credited', false,
    'credited', v_credit,
    'balance', v_balance
  );
END;
$$;


--
-- Name: record_paypal_intent(uuid, numeric, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.record_paypal_intent(p_user_id uuid, p_amount numeric, p_order_id text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.paypal_payment_intents (user_id, amount_usd, paypal_order_id, status)
  VALUES (p_user_id, p_amount, p_order_id, 'created')
  ON CONFLICT (paypal_order_id) DO UPDATE
    SET updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;


--
-- Name: refresh_rate_limits(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.refresh_rate_limits(p_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  UPDATE public.user_rate_limits SET
    bets_last_hour = CASE WHEN bets_hour_window_start < now() - interval '1 hour' THEN 0 ELSE bets_last_hour END,
    bets_hour_window_start = CASE WHEN bets_hour_window_start < now() - interval '1 hour' THEN now() ELSE bets_hour_window_start END,
    withdrawals_today = CASE WHEN withdrawals_day_start < CURRENT_DATE THEN 0 ELSE withdrawals_today END,
    withdrawals_day_start = CASE WHEN withdrawals_day_start < CURRENT_DATE THEN CURRENT_DATE ELSE withdrawals_day_start END,
    deposits_today = CASE WHEN deposits_day_start < CURRENT_DATE THEN 0 ELSE deposits_today END,
    deposits_day_start = CASE WHEN deposits_day_start < CURRENT_DATE THEN CURRENT_DATE ELSE deposits_day_start END,
    updated_at = now()
  WHERE user_id = p_user_id;
END;
$$;


--
-- Name: request_game_launch_notify(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_game_launch_notify(p_game_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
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


--
-- Name: reserve_fair_seed_nonce(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reserve_fair_seed_nonce(p_user_id uuid) RETURNS TABLE(seed_id uuid, server_seed text, server_seed_hash text, client_seed text, reserved_nonce integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  RETURN QUERY
  UPDATE public.fair_seeds fs
     SET nonce = fs.nonce + 1
   WHERE fs.user_id = p_user_id
     AND fs.is_active = true
  RETURNING fs.id, fs.server_seed, fs.server_seed_hash, fs.client_seed, fs.nonce - 1;
END;
$$;


--
-- Name: resolve_unmatched_paypal_payment(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resolve_unmatched_paypal_payment(p_unmatched_id uuid, p_target_user_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_row public.paypal_unmatched_payments%ROWTYPE;
  v_credit jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT * INTO v_row FROM public.paypal_unmatched_payments
   WHERE id = p_unmatched_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unmatched payment not found'; END IF;
  IF v_row.status <> 'unmatched' THEN
    RAISE EXCEPTION 'Already %', v_row.status;
  END IF;

  v_credit := public.record_paypal_capture(
    p_target_user_id,
    COALESCE(v_row.paypal_order_id, 'unmatched_' || v_row.paypal_capture_id),
    v_row.amount_usd,
    v_row.paypal_capture_id
  );

  UPDATE public.paypal_unmatched_payments
     SET status = 'assigned',
         assigned_user_id = p_target_user_id,
         resolved_by = auth.uid(),
         resolved_at = now()
   WHERE id = p_unmatched_id;

  INSERT INTO public.audit_logs(user_id, event_type, event_details, amount, source)
  VALUES (auth.uid(), 'paypal_unmatched_resolved',
    jsonb_build_object('unmatched_id', p_unmatched_id,
                       'target_user', p_target_user_id,
                       'capture_id', v_row.paypal_capture_id),
    v_row.amount_usd, 'rpc');

  RETURN v_credit;
END;
$$;


--
-- Name: rpc_admin_approve_withdrawal(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_admin_approve_withdrawal(p_withdrawal_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_wd public.crypto_withdrawals%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_wd FROM public.crypto_withdrawals WHERE id = p_withdrawal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_wd.status <> 'pending' THEN RAISE EXCEPTION 'NOT_PENDING: %', v_wd.status; END IF;

  UPDATE public.crypto_withdrawals
  SET status = 'processing', reviewed_by = auth.uid(), processed_at = now()
  WHERE id = p_withdrawal_id AND status = 'pending';

  RETURN jsonb_build_object('success', true, 'withdrawal_id', p_withdrawal_id, 'status', 'processing');
END;
$$;


--
-- Name: rpc_admin_reject_withdrawal(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_admin_reject_withdrawal(p_withdrawal_id uuid, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_wd public.crypto_withdrawals%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_wd FROM public.crypto_withdrawals WHERE id = p_withdrawal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_wd.status NOT IN ('pending','processing') THEN
    RAISE EXCEPTION 'NOT_REFUNDABLE: %', v_wd.status;
  END IF;

  -- Refund via atomic wrapper
  PERFORM public.apply_ledger_entry(
    v_wd.user_id, v_wd.amount, 'withdrawal_refund', p_withdrawal_id,
    'wd_refund_' || p_withdrawal_id::text,
    format('Rejected withdrawal: %s', COALESCE(p_reason, 'admin reject')),
    NULL
  );

  UPDATE public.crypto_withdrawals
  SET status = 'rejected', reviewed_by = auth.uid(),
      review_note = COALESCE(p_reason, 'admin reject'),
      processed_at = now()
  WHERE id = p_withdrawal_id;

  RETURN jsonb_build_object('success', true, 'withdrawal_id', p_withdrawal_id, 'refunded', v_wd.amount);
END;
$$;


--
-- Name: rpc_apply_reconciliation(uuid, numeric, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_apply_reconciliation(p_user_id uuid, p_amount numeric, p_description text, p_reference_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_is_admin boolean;
  v_balance numeric;
  v_new_id uuid;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'E_UNAUTHORIZED';
  END IF;
  SELECT public.has_role(v_caller, 'admin'::app_role) INTO v_is_admin;
  IF NOT COALESCE(v_is_admin, false) THEN
    RAISE EXCEPTION 'E_FORBIDDEN: admin role required';
  END IF;

  IF p_amount IS NULL OR p_amount = 0 THEN
    RAISE EXCEPTION 'E_BAD_AMOUNT';
  END IF;

  PERFORM set_config('app.ledger_engine', 'on', true);
  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

  SELECT balance INTO v_balance
    FROM public.casino_wallets
    WHERE user_id = p_user_id AND currency = 'USDT'
    FOR UPDATE;
  IF NOT FOUND THEN
    v_balance := 0;
  END IF;

  -- Append-only ledger row. Wallet balance is intentionally NOT mutated.
  -- balance_before = balance_after = current wallet, signalling "ledger-only adjustment".
  INSERT INTO public.casino_transactions
    (user_id, amount, type, reference_id, balance_before, balance_after,
     description, currency, engine)
  VALUES
    (p_user_id, p_amount, 'reconciliation', p_reference_id, v_balance, v_balance,
     p_description, 'USDT', 'recon-v1')
  RETURNING id INTO v_new_id;

  INSERT INTO public.admin_financial_actions
    (admin_id, action_type, target_user_id, amount, reason, metadata)
  VALUES
    (v_caller, 'ledger_reconciliation', p_user_id, p_amount,
     COALESCE(p_description, 'ledger reconciliation'),
     jsonb_build_object('tx_id', v_new_id, 'reference_id', p_reference_id, 'wallet_unchanged', true));

  RETURN jsonb_build_object('ok', true, 'tx_id', v_new_id, 'wallet_balance', v_balance);
END $$;


--
-- Name: rpc_assert_breaker_closed(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_assert_breaker_closed(p_scope text) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_state text;
BEGIN
  -- bypass for system reconcile / recovery
  IF current_setting('app.containment_bypass', true) = 'on' THEN RETURN; END IF;

  SELECT state INTO v_state FROM public.engine_circuit_breakers
   WHERE scope IN (p_scope, 'global')
   ORDER BY CASE WHEN scope='global' THEN 0 ELSE 1 END
   LIMIT 1;

  IF v_state = 'open' THEN
    RAISE EXCEPTION 'E_BREAKER_OPEN: %', p_scope USING ERRCODE = 'P0001';
  END IF;
END $$;


--
-- Name: rpc_auto_reset_due_breakers(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_auto_reset_due_breakers() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_n int;
BEGIN
  WITH upd AS (
    UPDATE public.engine_circuit_breakers
       SET state='closed', updated_at=now(), reason=COALESCE(reason,'')||' (auto-reset)'
     WHERE state='open' AND auto_reset_at IS NOT NULL AND auto_reset_at <= now()
     RETURNING 1
  ) SELECT count(*) INTO v_n FROM upd;
  RETURN COALESCE(v_n,0);
END $$;


--
-- Name: ledger_attestations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ledger_attestations (
    attestation_date date NOT NULL,
    merkle_root text NOT NULL,
    user_count integer NOT NULL,
    total_balance numeric NOT NULL,
    total_wagered numeric NOT NULL,
    total_won numeric NOT NULL,
    signed_at timestamp with time zone,
    signature text,
    signer_kid text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: rpc_build_daily_attestation(date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_build_daily_attestation(p_date date DEFAULT (((now() AT TIME ZONE 'UTC'::text))::date - 1)) RETURNS public.ledger_attestations
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_leaves text[];
  v_layer text[];
  v_next text[];
  v_i integer;
  v_root text;
  v_count integer := 0;
  v_total_balance numeric := 0;
  v_total_wagered numeric := 0;
  v_total_won numeric := 0;
  v_row record;
  v_att public.ledger_attestations;
BEGIN
  IF NOT (has_role(auth.uid(),'admin'::app_role) OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'admin or service_role only';
  END IF;

  v_leaves := ARRAY[]::text[];
  FOR v_row IN
    SELECT user_id, balance, chain_head_hash, total_wagered, total_won
      FROM public.wallet_balance_snapshot_daily
     WHERE snapshot_date = p_date
     ORDER BY user_id ASC
  LOOP
    v_leaves := v_leaves || encode(digest(
      v_row.user_id::text || '|' || v_row.balance::text || '|' || COALESCE(v_row.chain_head_hash,''),
      'sha256'), 'hex');
    v_count := v_count + 1;
    v_total_balance := v_total_balance + v_row.balance;
    v_total_wagered := v_total_wagered + v_row.total_wagered;
    v_total_won := v_total_won + v_row.total_won;
  END LOOP;

  IF v_count = 0 THEN
    v_root := encode(digest('empty:' || p_date::text, 'sha256'), 'hex');
  ELSE
    v_layer := v_leaves;
    WHILE array_length(v_layer, 1) > 1 LOOP
      v_next := ARRAY[]::text[];
      v_i := 1;
      WHILE v_i <= array_length(v_layer, 1) LOOP
        IF v_i + 1 <= array_length(v_layer, 1) THEN
          v_next := v_next || encode(digest(v_layer[v_i] || v_layer[v_i+1], 'sha256'), 'hex');
        ELSE
          -- odd node: duplicate
          v_next := v_next || encode(digest(v_layer[v_i] || v_layer[v_i], 'sha256'), 'hex');
        END IF;
        v_i := v_i + 2;
      END LOOP;
      v_layer := v_next;
    END LOOP;
    v_root := v_layer[1];
  END IF;

  INSERT INTO public.ledger_attestations AS a
    (attestation_date, merkle_root, user_count, total_balance, total_wagered, total_won)
  VALUES (p_date, v_root, v_count, v_total_balance, v_total_wagered, v_total_won)
  ON CONFLICT (attestation_date) DO UPDATE
    SET merkle_root = EXCLUDED.merkle_root, user_count = EXCLUDED.user_count,
        total_balance = EXCLUDED.total_balance, total_wagered = EXCLUDED.total_wagered,
        total_won = EXCLUDED.total_won, signed_at = NULL, signature = NULL
  RETURNING * INTO v_att;
  RETURN v_att;
END; $$;


--
-- Name: rpc_c7cards_settle(uuid, integer, jsonb, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_c7cards_settle(p_game_id uuid, p_winner_seat integer, p_final_state jsonb, p_payout numeric) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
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


--
-- Name: rpc_c7cards_start(numeric, jsonb, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_c7cards_start(p_bet_amount numeric, p_state jsonb, p_server_seed text, p_server_seed_hashed text, p_client_seed text, p_idempotency_key text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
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


--
-- Name: rpc_c7cards_update(uuid, integer, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_c7cards_update(p_game_id uuid, p_expected_nonce integer, p_new_state jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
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


--
-- Name: rpc_compute_withdrawable(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_compute_withdrawable(p_user_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  w           public.casino_wallets%ROWTYPE;
  v_realized  numeric := 0;
  v_cap       numeric := 0;
  v_withdraw  numeric := 0;
BEGIN
  SELECT * INTO w FROM public.casino_wallets
   WHERE user_id = p_user_id AND currency = 'USDT';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('withdrawable', 0, 'balance', 0, 'reason', 'NO_WALLET');
  END IF;

  -- Realized game profit, capped at 5× real deposits to defeat RTP/seed exploits
  v_realized := GREATEST(0, COALESCE(w.total_won,0) - COALESCE(w.total_wagered,0));
  v_realized := LEAST(v_realized, COALESCE(w.total_deposited,0) * 5);

  v_cap := GREATEST(0, COALESCE(w.total_deposited,0) - COALESCE(w.total_withdrawn,0) + v_realized);
  v_withdraw := LEAST(COALESCE(w.balance,0) - COALESCE(w.locked_balance,0), v_cap);
  v_withdraw := GREATEST(0, v_withdraw);

  RETURN jsonb_build_object(
    'withdrawable', v_withdraw,
    'balance', w.balance,
    'locked', w.locked_balance,
    'cap', v_cap,
    'total_deposited', w.total_deposited,
    'total_withdrawn', w.total_withdrawn,
    'realized_profit', v_realized,
    'quarantine', w.quarantine
  );
END
$$;


--
-- Name: rpc_crash_cashout_v2(uuid, uuid, uuid, numeric, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_crash_cashout_v2(p_user_id uuid, p_bet_id uuid, p_round_id uuid, p_mult_at numeric, p_idempotency_key text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_bet         public.crash_bets%ROWTYPE;
  v_round       public.crash_rounds%ROWTYPE;
  v_payout      numeric;
  v_new_balance numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

  -- Idempotent replay
  SELECT balance_after INTO v_new_balance
  FROM public.casino_transactions
  WHERE idempotency_key = p_idempotency_key;
  IF v_new_balance IS NOT NULL THEN
    SELECT * INTO v_bet FROM public.crash_bets WHERE id = p_bet_id;
    RETURN jsonb_build_object(
      'success', true,
      'payout', COALESCE(v_bet.payout, 0),
      'cashout_at', COALESCE(v_bet.cashout_at, p_mult_at),
      'new_balance', v_new_balance,
      'replayed', true
    );
  END IF;

  -- Validate round exists; allow cashout while round is running (status='running'/'waiting')
  SELECT * INTO v_round FROM public.crash_rounds WHERE id = p_round_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND: round'; END IF;

  -- If round already crashed, cap multiplier at crash_point
  IF v_round.crashed_at IS NOT NULL AND p_mult_at > v_round.crash_point THEN
    RAISE EXCEPTION 'INVALID: cashout above crash point';
  END IF;

  -- Atomic CAS: only cashout if still pending
  UPDATE public.crash_bets
  SET status = 'cashed',
      cashout_at = p_mult_at,
      payout = bet_amount * p_mult_at
  WHERE id = p_bet_id
    AND user_id = p_user_id
    AND round_id = p_round_id
    AND status = 'pending'
  RETURNING * INTO v_bet;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_PENDING: bet already settled or invalid';
  END IF;

  v_payout := v_bet.payout;

  v_new_balance := public.apply_ledger_entry(
    p_user_id      => p_user_id,
    p_amount       => v_payout,
    p_type         => 'win',
    p_reference_id => p_bet_id,
    p_idempotency_key => p_idempotency_key,
    p_description  => 'Crash cashout @ ' || p_mult_at::text || 'x',
    p_game_type    => 'crash'
  );

  RETURN jsonb_build_object(
    'success', true,
    'payout', v_payout,
    'cashout_at', p_mult_at,
    'new_balance', v_new_balance
  );
END;
$$;


--
-- Name: rpc_finalize_attestation(date, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_finalize_attestation(p_date date, p_signature text, p_kid text) RETURNS public.ledger_attestations
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_att public.ledger_attestations;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'service_role only'; END IF;
  UPDATE public.ledger_attestations
     SET signature = p_signature, signer_kid = p_kid, signed_at = now()
   WHERE attestation_date = p_date
  RETURNING * INTO v_att;
  IF v_att IS NULL THEN RAISE EXCEPTION 'attestation not found for %', p_date; END IF;
  RETURN v_att;
END; $$;


--
-- Name: rpc_log_dual_path(text, text, uuid, text, integer, text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_log_dual_path(p_route text, p_engine text, p_user_id uuid, p_status text, p_duration_ms integer DEFAULT NULL::integer, p_request_id text DEFAULT NULL::text, p_error_code text DEFAULT NULL::text, p_details jsonb DEFAULT '{}'::jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  INSERT INTO public.dual_path_log(route,engine,user_id,status,duration_ms,request_id,error_code,details)
  VALUES (p_route,p_engine,p_user_id,p_status,p_duration_ms,p_request_id,p_error_code,COALESCE(p_details,'{}'::jsonb));
EXCEPTION WHEN OTHERS THEN NULL;
END; $$;


--
-- Name: rpc_mines_cashout(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_mines_cashout(p_game_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user_id   UUID := auth.uid();
  v_game      public.mines_games%ROWTYPE;
  v_payout    NUMERIC;
  v_threshold NUMERIC;
  v_hold_id   UUID;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  v_threshold := public.get_system_config('treasury_review_threshold');

  SELECT * INTO v_game FROM public.mines_games
   WHERE id = p_game_id AND user_id = v_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GAME_NOT_FOUND'; END IF;
  IF v_game.status <> 'active' THEN RAISE EXCEPTION 'GAME_NOT_ACTIVE'; END IF;
  IF COALESCE(array_length(v_game.revealed_tiles, 1), 0) = 0 THEN
    RAISE EXCEPTION 'MUST_REVEAL_AT_LEAST_ONE_TILE';
  END IF;

  v_payout := ROUND(v_game.bet_amount * v_game.multiplier, 2);

  UPDATE public.user_rate_limits
  SET active_games = GREATEST(active_games - 1, 0), updated_at = now()
  WHERE user_id = v_user_id;

  IF v_payout > v_threshold THEN
    -- Hold for treasury review
    INSERT INTO public.payout_holds (user_id, amount, hold_type, reference_id)
    VALUES (v_user_id, v_payout, 'cashout', p_game_id)
    RETURNING id INTO v_hold_id;

    UPDATE public.mines_games
    SET status = 'cashed_out', payout = v_payout, completed_at = now()
    WHERE id = p_game_id;

    RETURN jsonb_build_object(
      'success', true, 'held_for_review', true,
      'hold_id', v_hold_id, 'payout', v_payout,
      'server_seed', v_game.server_seed,
      'mine_positions', v_game.mine_positions
    );
  END IF;

  -- Normal payout via atomic wrapper
  PERFORM public.apply_ledger_entry(
    v_user_id, v_payout, 'win', p_game_id,
    'mines_cashout_' || p_game_id::text,
    'Mines cashout', 'mines'
  );

  UPDATE public.mines_games
  SET status = 'cashed_out', payout = v_payout, completed_at = now()
  WHERE id = p_game_id;

  RETURN jsonb_build_object(
    'success', true, 'held_for_review', false,
    'payout', v_payout, 'multiplier', v_game.multiplier,
    'server_seed', v_game.server_seed,
    'mine_positions', v_game.mine_positions
  );
END;
$$;


--
-- Name: rpc_mines_reveal_v2(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_mines_reveal_v2(p_game_id uuid, p_tile integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user_id   UUID := auth.uid();
  v_game      public.mines_games%ROWTYPE;
  v_is_mine   BOOLEAN;
  v_safe      INT;
  v_revealed  INT;
  v_mult      NUMERIC;
  v_factor    NUMERIC;
  i           INT;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_tile < 0 OR p_tile > 24 THEN RAISE EXCEPTION 'TILE_INVALID'; END IF;

  SELECT * INTO v_game FROM public.mines_games
   WHERE id = p_game_id AND user_id = v_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GAME_NOT_FOUND'; END IF;
  IF v_game.status <> 'active' THEN RAISE EXCEPTION 'GAME_NOT_ACTIVE: %', v_game.status; END IF;
  IF p_tile = ANY(v_game.revealed_tiles) THEN RAISE EXCEPTION 'TILE_ALREADY_REVEALED'; END IF;

  v_is_mine := p_tile = ANY(v_game.mine_positions);

  IF v_is_mine THEN
    UPDATE public.mines_games
    SET status = 'busted',
        revealed_tiles = revealed_tiles || p_tile,
        completed_at = now()
    WHERE id = p_game_id;

    UPDATE public.user_rate_limits
    SET active_games = GREATEST(active_games - 1, 0), updated_at = now()
    WHERE user_id = v_user_id;

    RETURN jsonb_build_object(
      'success', true, 'is_mine', true, 'game_over', true,
      'mine_positions', v_game.mine_positions,
      'server_seed', v_game.server_seed
    );
  END IF;

  -- Combinatorial multiplier × (1 - 0.03 house edge)
  v_safe := 25 - v_game.mines_count;
  v_revealed := COALESCE(array_length(v_game.revealed_tiles, 1), 0) + 1;
  v_factor := 1.0;
  FOR i IN 0..(v_revealed - 1) LOOP
    v_factor := v_factor * ((25 - i)::numeric / (v_safe - i)::numeric);
  END LOOP;
  v_mult := ROUND((v_factor * 0.97)::numeric, 4);

  UPDATE public.mines_games
  SET revealed_tiles = revealed_tiles || p_tile,
      multiplier = v_mult
  WHERE id = p_game_id;

  RETURN jsonb_build_object(
    'success', true, 'is_mine', false, 'game_over', false,
    'multiplier', v_mult,
    'potential_payout', ROUND(v_game.bet_amount * v_mult, 2),
    'revealed_count', v_revealed
  );
END;
$$;


--
-- Name: rpc_place_mines_bet(numeric, integer, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_place_mines_bet(p_bet_amount numeric, p_mines_count integer, p_client_seed text, p_idempotency_key text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user_id     UUID := auth.uid();
  v_existing    UUID;
  v_rate        public.user_rate_limits%ROWTYPE;
  v_game_id     UUID := gen_random_uuid();
  v_server_seed TEXT;
  v_mine_pos    INT[];
  v_nonce       INT;
  v_max_bet     NUMERIC;
  v_min_bet     NUMERIC;
  v_max_bets_hr NUMERIC;
  v_max_games   NUMERIC;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_idempotency_key IS NULL OR length(p_idempotency_key) < 8 THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  -- Idempotency: return existing game if already placed
  SELECT id INTO v_existing FROM public.mines_games
   WHERE idempotency_key = p_idempotency_key AND user_id = v_user_id;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('success', true, 'game_id', v_existing, 'idempotent', true);
  END IF;

  v_max_bet     := public.get_system_config('max_bet');
  v_min_bet     := public.get_system_config('min_bet');
  v_max_bets_hr := public.get_system_config('max_bets_per_hour');
  v_max_games   := public.get_system_config('max_active_games');

  IF p_bet_amount < v_min_bet OR p_bet_amount > v_max_bet THEN
    RAISE EXCEPTION 'BET_OUT_OF_RANGE: % to %', v_min_bet, v_max_bet;
  END IF;
  IF p_mines_count < 1 OR p_mines_count > 24 THEN
    RAISE EXCEPTION 'MINES_COUNT_INVALID';
  END IF;

  PERFORM public.ensure_user_setup(v_user_id);
  PERFORM public.refresh_rate_limits(v_user_id);

  -- Lock rate_limits
  SELECT * INTO v_rate FROM public.user_rate_limits
   WHERE user_id = v_user_id FOR UPDATE;

  IF v_rate.bets_last_hour >= v_max_bets_hr THEN
    RAISE EXCEPTION 'RATE_LIMIT_BETS_HOUR';
  END IF;
  IF v_rate.active_games >= v_max_games THEN
    RAISE EXCEPTION 'TOO_MANY_ACTIVE_GAMES';
  END IF;

  -- Generate game data
  v_server_seed := encode(gen_random_bytes(32), 'hex');
  v_nonce := (SELECT COALESCE(MAX(nonce), 0) + 1 FROM public.mines_games WHERE user_id = v_user_id);

  SELECT array_agg(pos ORDER BY ord) INTO v_mine_pos
  FROM (
    SELECT pos, md5(v_server_seed || pos::text || v_nonce::text) AS ord
    FROM generate_series(0, 24) AS pos
    ORDER BY md5(v_server_seed || pos::text || v_nonce::text)
    LIMIT p_mines_count
  ) sub;

  -- Debit wallet via atomic wrapper
  PERFORM public.apply_ledger_entry(
    v_user_id, -p_bet_amount, 'bet', v_game_id,
    'mines_bet_' || p_idempotency_key,
    'Mines bet', 'mines'
  );

  INSERT INTO public.mines_games (
    id, user_id, bet_amount, mines_count, mine_positions,
    server_seed, client_seed, nonce, idempotency_key
  ) VALUES (
    v_game_id, v_user_id, p_bet_amount, p_mines_count, v_mine_pos,
    v_server_seed, COALESCE(p_client_seed, 'default'), v_nonce, p_idempotency_key
  );

  UPDATE public.user_rate_limits
  SET bets_last_hour = bets_last_hour + 1,
      active_games = active_games + 1,
      updated_at = now()
  WHERE user_id = v_user_id;

  RETURN jsonb_build_object(
    'success', true, 'game_id', v_game_id,
    'mines_count', p_mines_count, 'bet_amount', p_bet_amount,
    'server_seed_hash', encode(digest(v_server_seed, 'sha256'), 'hex'),
    'idempotent', false
  );
END;
$$;


--
-- Name: rpc_process_deposit(uuid, numeric, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_process_deposit(p_user_id uuid, p_amount numeric, p_payment_id text, p_provider text, p_description text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_idem TEXT := 'deposit_' || p_provider || '_' || p_payment_id;
  v_balance NUMERIC;
  v_existing NUMERIC;
BEGIN
  IF p_amount <= 0 THEN RAISE EXCEPTION 'AMOUNT_INVALID'; END IF;

  SELECT balance_after INTO v_existing FROM public.casino_transactions WHERE idempotency_key = v_idem;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'balance', v_existing);
  END IF;

  PERFORM public.ensure_user_setup(p_user_id);

  v_balance := public.apply_ledger_entry(
    p_user_id, p_amount, 'deposit', NULL, v_idem,
    COALESCE(p_description, format('%s deposit %s', p_provider, p_payment_id)),
    NULL
  );

  PERFORM public.refresh_rate_limits(p_user_id);
  UPDATE public.user_rate_limits
  SET deposits_today = deposits_today + 1, updated_at = now()
  WHERE user_id = p_user_id;

  RETURN jsonb_build_object('success', true, 'idempotent', false, 'balance', v_balance);
END;
$$;


--
-- Name: rpc_quarantine_sweep(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_quarantine_sweep() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_n int := 0; r record;
BEGIN
  FOR r IN
    SELECT DISTINCT user_id
      FROM public.convergence_diffs
     WHERE severity='CRITICAL' AND user_id IS NOT NULL
       AND detected_at > now() - interval '15 minutes'
  LOOP
    UPDATE public.casino_wallets
       SET quarantine=true,
           quarantine_reason=COALESCE(quarantine_reason,'auto: critical convergence drift'),
           quarantined_at=COALESCE(quarantined_at, now())
     WHERE user_id=r.user_id AND quarantine=false;
    IF FOUND THEN v_n := v_n + 1; END IF;
  END LOOP;
  RETURN v_n;
END $$;


--
-- Name: rpc_quarantine_wallet(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_quarantine_wallet(p_user_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_before jsonb; v_after jsonb;
BEGIN
  SELECT to_jsonb(w) INTO v_before FROM public.casino_wallets w WHERE user_id=p_user_id;
  UPDATE public.casino_wallets
     SET quarantine=true, quarantine_reason=p_reason, quarantined_at=now()
   WHERE user_id=p_user_id;
  SELECT to_jsonb(w) INTO v_after FROM public.casino_wallets w WHERE user_id=p_user_id;

  INSERT INTO public.admin_financial_actions(admin_id, action, target_user_id, before_state, after_state, reason)
  VALUES (auth.uid(), 'wallet_quarantine', p_user_id, v_before, v_after, p_reason);
END $$;


--
-- Name: rpc_recompute_wallet_from_ledger(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_recompute_wallet_from_ledger(p_user_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_sum numeric; v_old numeric;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  PERFORM set_config('app.ledger_engine', 'on', true);
  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

  SELECT COALESCE(SUM(amount),0) INTO v_sum FROM public.casino_transactions WHERE user_id = p_user_id;
  SELECT balance INTO v_old FROM public.casino_wallets WHERE user_id=p_user_id AND currency='USDT' FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.casino_wallets (user_id, balance, currency) VALUES (p_user_id, v_sum, 'USDT');
    v_old := 0;
  ELSE
    UPDATE public.casino_wallets SET balance = v_sum, updated_at = now()
    WHERE user_id=p_user_id AND currency='USDT';
  END IF;

  INSERT INTO public.audit_logs (event_type, user_id, event_details, source)
  VALUES ('wallet_recompute_from_ledger', p_user_id,
          jsonb_build_object('old', v_old, 'new', v_sum, 'drift', v_sum - v_old),
          'rpc_recompute_wallet_from_ledger');

  RETURN jsonb_build_object('user_id', p_user_id, 'old_balance', v_old, 'new_balance', v_sum, 'drift', v_sum - v_old);
END $$;


--
-- Name: rpc_reconcile_user(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_reconcile_user(p_user_id uuid) RETURNS TABLE(user_id uuid, projection_balance numeric, ledger_sum numeric, drift numeric, severity text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_bal numeric; v_sum numeric; v_drift numeric; v_sev text;
BEGIN
  IF NOT (has_role(auth.uid(),'admin'::app_role) OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'admin or service_role only';
  END IF;
  SELECT balance INTO v_bal FROM public.casino_wallets WHERE casino_wallets.user_id = p_user_id;
  SELECT COALESCE(SUM(CASE WHEN type IN ('deposit','win','bonus','refund','adjustment_credit') THEN amount
                           WHEN type IN ('bet','withdrawal','adjustment_debit') THEN -amount
                           ELSE 0 END), 0)
    INTO v_sum FROM public.casino_transactions WHERE casino_transactions.user_id = p_user_id;
  v_drift := COALESCE(v_bal,0) - v_sum;
  v_sev := CASE WHEN abs(v_drift) < 0.000001 THEN 'ok'
                WHEN abs(v_drift) < 0.01 THEN 'low'
                WHEN abs(v_drift) < 1 THEN 'warn'
                ELSE 'critical' END;
  IF v_sev <> 'ok' THEN
    INSERT INTO public.convergence_diffs(rule_name, severity, user_id, expected, actual, diff, entity_ref, details)
    VALUES ('user_reconcile', v_sev, p_user_id, v_sum, v_bal, v_drift, 'casino_wallets',
            jsonb_build_object('source','rpc_reconcile_user'));
  END IF;
  user_id := p_user_id; projection_balance := v_bal; ledger_sum := v_sum; drift := v_drift; severity := v_sev;
  RETURN NEXT;
END; $$;


--
-- Name: rpc_reconcile_wallets(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_reconcile_wallets() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_run_id BIGINT;
  v_start TIMESTAMPTZ := clock_timestamp();
  v_wallets INTEGER := 0;
  v_critical INTEGER := 0;
  v_warning INTEGER := 0;
  v_info INTEGER := 0;
  v_added INTEGER;
  v_eps NUMERIC := 0.01;
BEGIN
  INSERT INTO public.reconcile_runs(started_at) VALUES (v_start) RETURNING id INTO v_run_id;

  -- R1
  WITH ledger AS (SELECT user_id, COALESCE(SUM(amount),0) AS s FROM public.casino_transactions GROUP BY user_id),
  diffs AS (
    SELECT w.user_id, COALESCE(w.balance,0)+COALESCE(w.locked_balance,0) AS expected, COALESCE(l.s,0) AS actual
    FROM public.casino_wallets w LEFT JOIN ledger l ON l.user_id=w.user_id
  ),
  ins AS (
    INSERT INTO public.convergence_diffs(rule_name,severity,user_id,expected,actual,diff,details,reconcile_run_id)
    SELECT 'R1_wallet_vs_ledger','CRITICAL',user_id,expected,actual,expected-actual,
           jsonb_build_object('note','wallet.balance+locked != sum(ledger.amount)'),v_run_id
    FROM diffs WHERE ABS(expected-actual) > v_eps
    RETURNING 1
  ) SELECT COUNT(*) INTO v_added FROM ins;
  v_critical := v_critical + v_added;

  SELECT COUNT(*) INTO v_wallets FROM public.casino_wallets;

  -- R3
  WITH missing AS (
    SELECT cw.id, cw.user_id, cw.net_amount FROM public.crypto_withdrawals cw
    WHERE cw.status='completed' AND NOT EXISTS (
      SELECT 1 FROM public.casino_transactions ct WHERE ct.reference_id=cw.id AND ct.type='withdrawal'
    )
  ), ins AS (
    INSERT INTO public.convergence_diffs(rule_name,severity,user_id,entity_ref,expected,actual,diff,details,reconcile_run_id)
    SELECT 'R3_withdrawal_missing_ledger','CRITICAL',user_id,id::text,net_amount,0,net_amount,
           jsonb_build_object('note','completed withdrawal lacks ledger entry'),v_run_id
    FROM missing RETURNING 1
  ) SELECT COUNT(*) INTO v_added FROM ins;
  v_critical := v_critical + v_added;

  -- R4
  WITH dups AS (
    SELECT reference_id,type,COUNT(*) AS c,SUM(amount) AS total
    FROM public.casino_transactions WHERE reference_id IS NOT NULL
    GROUP BY reference_id,type HAVING COUNT(*)>1
  ), ins AS (
    INSERT INTO public.convergence_diffs(rule_name,severity,entity_ref,expected,actual,diff,details,reconcile_run_id)
    SELECT 'R4_duplicate_reference','CRITICAL',reference_id::text||'|'||type,1,c,c-1,
           jsonb_build_object('total_amount',total,'type',type),v_run_id
    FROM dups RETURNING 1
  ) SELECT COUNT(*) INTO v_added FROM ins;
  v_critical := v_critical + v_added;

  -- R7
  WITH negs AS (SELECT user_id,balance,locked_balance FROM public.casino_wallets WHERE balance<0 OR locked_balance<0),
  ins AS (
    INSERT INTO public.convergence_diffs(rule_name,severity,user_id,expected,actual,diff,details,reconcile_run_id)
    SELECT 'R7_negative_balance','CRITICAL',user_id,0,balance,balance,
           jsonb_build_object('locked_balance',locked_balance),v_run_id
    FROM negs RETURNING 1
  ) SELECT COUNT(*) INTO v_added FROM ins;
  v_critical := v_critical + v_added;

  -- R5 INFO
  WITH stats AS (SELECT engine,COUNT(*) AS c FROM public.casino_transactions WHERE created_at>now()-interval '1 hour' GROUP BY engine),
  ins AS (
    INSERT INTO public.convergence_diffs(rule_name,severity,entity_ref,expected,actual,diff,details,reconcile_run_id)
    SELECT 'R5_engine_volume_1h','INFO',engine,NULL,c,NULL,jsonb_build_object('window','1h'),v_run_id
    FROM stats RETURNING 1
  ) SELECT COUNT(*) INTO v_added FROM ins;
  v_info := v_info + v_added;

  -- R6 WARNING
  WITH v2 AS (
    SELECT COUNT(*) FILTER (WHERE status='ok') AS ok_c, COUNT(*) FILTER (WHERE status='error') AS err_c, COUNT(*) AS total_c
    FROM public.dual_path_log WHERE engine='v2' AND created_at>now()-interval '1 hour'
  ), ins AS (
    INSERT INTO public.convergence_diffs(rule_name,severity,entity_ref,expected,actual,diff,details,reconcile_run_id)
    SELECT 'R6_v2_error_rate_1h','WARNING','v2',0.01,err_c::numeric/total_c,(err_c::numeric/total_c)-0.01,
           jsonb_build_object('ok',ok_c,'err',err_c,'total',total_c),v_run_id
    FROM v2 WHERE total_c>0 AND (err_c::numeric/total_c)>0.01
    RETURNING 1
  ) SELECT COUNT(*) INTO v_added FROM ins;
  v_warning := v_warning + v_added;

  UPDATE public.reconcile_runs
  SET finished_at=clock_timestamp(),
      duration_ms=EXTRACT(MILLISECONDS FROM (clock_timestamp()-v_start))::int,
      wallets_checked=v_wallets, critical_count=v_critical,
      warning_count=v_warning, info_count=v_info,
      summary=jsonb_build_object('eps',v_eps)
  WHERE id=v_run_id;

  RETURN jsonb_build_object('run_id',v_run_id,'wallets',v_wallets,'critical',v_critical,'warning',v_warning,'info',v_info);
EXCEPTION WHEN OTHERS THEN
  UPDATE public.reconcile_runs SET finished_at=clock_timestamp(), error=SQLERRM WHERE id=v_run_id;
  RAISE;
END; $$;


--
-- Name: rpc_release_due_holds(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_release_due_holds() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_released int := 0; v_skipped int := 0; v_failed int := 0; r record; v_open boolean;
BEGIN
  SELECT (state='open') INTO v_open FROM public.engine_circuit_breakers WHERE scope='withdrawals';
  IF v_open THEN RETURN jsonb_build_object('released',0,'skipped',0,'failed',0,'reason','withdrawals_breaker_open'); END IF;

  FOR r IN
    SELECT h.* FROM public.payout_holds h
     WHERE h.status='pending'
       AND h.release_after IS NOT NULL
       AND h.release_after <= now()
     LIMIT 200
  LOOP
    -- skip quarantined
    IF EXISTS (SELECT 1 FROM public.casino_wallets WHERE user_id=r.user_id AND quarantine=true) THEN
      v_skipped := v_skipped + 1; CONTINUE;
    END IF;
    BEGIN
      UPDATE public.payout_holds
         SET status='released', reviewed_at=now(), review_note='auto-released by F4 watchdog'
       WHERE id=r.id;
      v_released := v_released + 1;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.payout_holds SET attempts=attempts+1, last_error=SQLERRM WHERE id=r.id;
      v_failed := v_failed + 1;
    END;
  END LOOP;

  RETURN jsonb_build_object('released', v_released, 'skipped', v_skipped, 'failed', v_failed);
END $$;


--
-- Name: rpc_release_quarantine(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_release_quarantine(p_user_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_before jsonb; v_after jsonb;
BEGIN
  PERFORM public.assert_admin_high_risk();
  SELECT to_jsonb(w) INTO v_before FROM public.casino_wallets w WHERE user_id=p_user_id;
  UPDATE public.casino_wallets
     SET quarantine=false, quarantine_reason=NULL, quarantined_at=NULL
   WHERE user_id=p_user_id;
  SELECT to_jsonb(w) INTO v_after FROM public.casino_wallets w WHERE user_id=p_user_id;

  INSERT INTO public.admin_financial_actions(admin_id, action, target_user_id, before_state, after_state, reason)
  VALUES (auth.uid(), 'wallet_release', p_user_id, v_before, v_after, p_reason);
END $$;


--
-- Name: rpc_replay_attestation(date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_replay_attestation(p_date date) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_stored text; v_recomputed text; v_users int;
BEGIN
  SELECT merkle_root INTO v_stored FROM public.ledger_attestations WHERE attestation_date=p_date;
  IF v_stored IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_attestation_for_date');
  END IF;

  SELECT encode(digest(string_agg(user_id::text||':'||balance::text||':'||COALESCE(ledger_chain_head_hash,''), '|' ORDER BY user_id), 'sha256'), 'hex'),
         count(*)
    INTO v_recomputed, v_users
    FROM public.wallet_balance_snapshot_daily
   WHERE snapshot_date = p_date;

  RETURN jsonb_build_object('ok', v_stored = v_recomputed, 'stored', v_stored, 'recomputed', v_recomputed, 'users', v_users);
END $$;


--
-- Name: rpc_request_withdrawal_v2(numeric, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_request_withdrawal_v2(p_amount numeric, p_chain text, p_to_address text, p_idempotency_key text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user_id  UUID := auth.uid();
  v_wallet   public.casino_wallets%ROWTYPE;
  v_rate     public.user_rate_limits%ROWTYPE;
  v_existing UUID;
  v_wd_id    UUID := gen_random_uuid();
  v_max_wd_day NUMERIC;
  v_max_amt    NUMERIC;
  v_min_amt    NUMERIC;
  v_fee        NUMERIC := 1.0;
  v_cap_info   JSONB;
  v_withdrawable NUMERIC;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED'; END IF;
  IF p_idempotency_key IS NULL OR length(p_idempotency_key) < 8 THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;
  IF p_chain IS NULL OR p_to_address IS NULL OR length(p_to_address) < 10 THEN
    RAISE EXCEPTION 'INVALID_ADDRESS';
  END IF;

  SELECT id INTO v_existing FROM public.crypto_withdrawals
   WHERE idempotency_key = p_idempotency_key AND user_id = v_user_id;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('success', true, 'withdrawal_id', v_existing, 'idempotent', true);
  END IF;

  v_max_wd_day := public.get_system_config('max_withdrawals_per_day');
  v_max_amt    := public.get_system_config('max_withdrawal');
  v_min_amt    := public.get_system_config('min_withdrawal');

  IF p_amount < v_min_amt OR p_amount > v_max_amt THEN
    RAISE EXCEPTION 'WITHDRAWAL_OUT_OF_RANGE: % to %', v_min_amt, v_max_amt;
  END IF;

  PERFORM public.ensure_user_setup(v_user_id);
  PERFORM public.refresh_rate_limits(v_user_id);

  SELECT * INTO v_rate FROM public.user_rate_limits
   WHERE user_id = v_user_id FOR UPDATE;
  IF v_rate.withdrawals_today >= v_max_wd_day THEN
    RAISE EXCEPTION 'RATE_LIMIT_WITHDRAWALS_DAY';
  END IF;

  SELECT * INTO v_wallet FROM public.casino_wallets
   WHERE user_id = v_user_id AND currency = 'USDT' FOR UPDATE;

  IF v_wallet.quarantine THEN
    RAISE EXCEPTION 'WALLET_QUARANTINED';
  END IF;

  -- New anti-mock-cashout gate
  IF COALESCE(v_wallet.total_deposited,0) <= 0 THEN
    RAISE EXCEPTION 'NO_VERIFIED_DEPOSIT';
  END IF;

  v_cap_info := public.rpc_compute_withdrawable(v_user_id);
  v_withdrawable := (v_cap_info->>'withdrawable')::numeric;

  IF p_amount > v_withdrawable THEN
    RAISE EXCEPTION 'EXCEEDS_WITHDRAWABLE_CAP: max %', v_withdrawable;
  END IF;

  IF v_wallet.balance - v_wallet.locked_balance < p_amount THEN
    RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE_BALANCE';
  END IF;

  PERFORM public.apply_ledger_entry(
    v_user_id, -p_amount, 'withdrawal', v_wd_id,
    'wd_' || p_idempotency_key,
    format('Withdrawal request %s %s', p_chain, p_to_address),
    NULL
  );

  INSERT INTO public.crypto_withdrawals (
    id, user_id, chain, to_address, amount, net_amount, fee, status, idempotency_key
  ) VALUES (
    v_wd_id, v_user_id, p_chain, p_to_address, p_amount,
    GREATEST(p_amount - v_fee, 0), v_fee, 'pending', p_idempotency_key
  );

  UPDATE public.user_rate_limits
  SET withdrawals_today = withdrawals_today + 1, updated_at = now()
  WHERE user_id = v_user_id;

  RETURN jsonb_build_object(
    'success', true,
    'withdrawal_id', v_wd_id,
    'amount', p_amount,
    'fee', v_fee,
    'net_amount', GREATEST(p_amount - v_fee, 0)
  );
END
$$;


--
-- Name: rpc_reset_breaker(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_reset_breaker(p_scope text, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  PERFORM public.assert_admin_high_risk();
  UPDATE public.engine_circuit_breakers
     SET state='closed', reason=p_reason, auto_reset_at=NULL, updated_at=now()
   WHERE scope=p_scope;
  INSERT INTO public.audit_logs (event_type, source, event_details, user_id)
  VALUES ('breaker_reset', p_scope, jsonb_build_object('reason', p_reason), auth.uid());
END $$;


--
-- Name: rpc_safe_recompute_wallet(uuid, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_safe_recompute_wallet(p_user_id uuid, p_reason text, p_force boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_before numeric; v_after numeric; v_max numeric; v_delta numeric;
BEGIN
  PERFORM public.assert_admin_high_risk();
  SELECT value INTO v_max FROM public.containment_thresholds WHERE key='max_safe_recompute_delta_usd';
  v_max := COALESCE(v_max, 50);

  SELECT balance INTO v_before FROM public.casino_wallets WHERE user_id=p_user_id AND currency='USDT';
  PERFORM set_config('app.containment_bypass', 'on', true);
  PERFORM public.rpc_recompute_wallet_from_ledger(p_user_id);
  SELECT balance INTO v_after FROM public.casino_wallets WHERE user_id=p_user_id AND currency='USDT';

  v_delta := ABS(COALESCE(v_after,0) - COALESCE(v_before,0));
  IF v_delta > v_max AND NOT p_force THEN
    -- rollback by recomputing again (it's idempotent), but raise to signal
    RAISE EXCEPTION 'E_DELTA_TOO_LARGE: % > %', v_delta, v_max USING ERRCODE='P0001';
  END IF;

  INSERT INTO public.admin_financial_actions(admin_id, action, target_user_id, before_state, after_state, reason)
  VALUES (auth.uid(), 'safe_recompute_wallet', p_user_id,
          jsonb_build_object('balance', v_before),
          jsonb_build_object('balance', v_after, 'delta', v_delta, 'force', p_force),
          p_reason);

  RETURN jsonb_build_object('before', v_before, 'after', v_after, 'delta', v_delta);
END $$;


--
-- Name: rpc_self_test(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_self_test() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_start timestamptz := clock_timestamp();
  v_ok boolean := true;
  v_err text;
  v_duration_ms int;
BEGIN
  -- Synthetic check inside a SAVEPOINT-equivalent: BEGIN/EXCEPTION block.
  BEGIN
    PERFORM 1 FROM public.casino_wallets LIMIT 1;
    PERFORM 1 FROM public.casino_transactions LIMIT 1;
    PERFORM 1 FROM public.ledger_chain_heads LIMIT 1;
    PERFORM public.rpc_reconcile_user('00000000-0000-0000-0000-000000000000'::uuid);
  EXCEPTION WHEN OTHERS THEN
    v_ok := false;
    v_err := SQLERRM;
  END;

  v_duration_ms := EXTRACT(MILLISECONDS FROM clock_timestamp() - v_start)::int;

  INSERT INTO public.dual_path_log(route, engine, status, duration_ms, error_code, details)
  VALUES (
    'rpc_self_test', 'v2',
    CASE WHEN v_ok THEN 'ok' ELSE 'error' END,
    v_duration_ms,
    v_err,
    jsonb_build_object('ts', now())
  );

  RETURN jsonb_build_object('ok', v_ok, 'error', v_err, 'duration_ms', v_duration_ms);
END;
$$;


--
-- Name: rpc_snapshot_all_daily(date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_snapshot_all_daily(p_date date DEFAULT ((now() AT TIME ZONE 'UTC'::text))::date) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_uid uuid; v_count integer := 0;
BEGIN
  IF NOT (has_role(auth.uid(),'admin'::app_role) OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'admin or service_role only';
  END IF;
  FOR v_uid IN SELECT user_id FROM public.casino_wallets LOOP
    PERFORM public.rpc_snapshot_user_daily(v_uid, p_date);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END; $$;


--
-- Name: wallet_balance_snapshot_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wallet_balance_snapshot_daily (
    snapshot_date date NOT NULL,
    user_id uuid NOT NULL,
    balance numeric NOT NULL,
    locked_balance numeric DEFAULT 0 NOT NULL,
    total_wagered numeric DEFAULT 0 NOT NULL,
    total_won numeric DEFAULT 0 NOT NULL,
    total_deposited numeric DEFAULT 0 NOT NULL,
    total_withdrawn numeric DEFAULT 0 NOT NULL,
    chain_head_seq bigint DEFAULT 0 NOT NULL,
    chain_head_hash text DEFAULT ''::text NOT NULL,
    ledger_sum numeric DEFAULT 0 NOT NULL,
    drift numeric DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: rpc_snapshot_user_daily(uuid, date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_snapshot_user_daily(p_user_id uuid, p_date date DEFAULT ((now() AT TIME ZONE 'UTC'::text))::date) RETURNS public.wallet_balance_snapshot_daily
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_wallet record;
  v_head record;
  v_ledger_sum numeric;
  v_row public.wallet_balance_snapshot_daily;
BEGIN
  IF NOT (has_role(auth.uid(),'admin'::app_role) OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'admin or service_role only';
  END IF;

  SELECT * INTO v_wallet FROM public.casino_wallets WHERE user_id = p_user_id;
  IF v_wallet IS NULL THEN RAISE EXCEPTION 'wallet not found for %', p_user_id; END IF;

  SELECT last_seq AS chain_head_seq, last_hash AS chain_head_hash
    INTO v_head FROM public.ledger_chain_heads WHERE user_id = p_user_id;

  SELECT COALESCE(SUM(CASE WHEN type IN ('deposit','win','bonus','refund','adjustment_credit') THEN amount
                           WHEN type IN ('bet','withdrawal','adjustment_debit') THEN -amount
                           ELSE 0 END), 0)
    INTO v_ledger_sum
    FROM public.casino_transactions WHERE user_id = p_user_id;

  INSERT INTO public.wallet_balance_snapshot_daily AS s
    (snapshot_date, user_id, balance, locked_balance, total_wagered, total_won, total_deposited, total_withdrawn,
     chain_head_seq, chain_head_hash, ledger_sum, drift)
  VALUES (p_date, p_user_id, v_wallet.balance, v_wallet.locked_balance, v_wallet.total_wagered, v_wallet.total_won,
          v_wallet.total_deposited, v_wallet.total_withdrawn,
          COALESCE(v_head.chain_head_seq,0), COALESCE(v_head.chain_head_hash,''),
          v_ledger_sum, v_wallet.balance - v_ledger_sum)
  ON CONFLICT (snapshot_date, user_id) DO UPDATE
    SET balance = EXCLUDED.balance, locked_balance = EXCLUDED.locked_balance,
        total_wagered = EXCLUDED.total_wagered, total_won = EXCLUDED.total_won,
        total_deposited = EXCLUDED.total_deposited, total_withdrawn = EXCLUDED.total_withdrawn,
        chain_head_seq = EXCLUDED.chain_head_seq, chain_head_hash = EXCLUDED.chain_head_hash,
        ledger_sum = EXCLUDED.ledger_sum, drift = EXCLUDED.drift
  RETURNING * INTO v_row;
  RETURN v_row;
END; $$;


--
-- Name: rpc_snapshot_wallets_pre_v2(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_snapshot_wallets_pre_v2() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_count INTEGER;
BEGIN
  INSERT INTO public.wallet_balance_snapshot_pre_v2(user_id,balance,locked_balance,total_wagered,total_won,total_deposited,total_withdrawn,ledger_sum)
  SELECT w.user_id, COALESCE(w.balance,0), COALESCE(w.locked_balance,0),
         COALESCE(w.total_wagered,0), COALESCE(w.total_won,0),
         COALESCE(w.total_deposited,0), COALESCE(w.total_withdrawn,0),
         COALESCE((SELECT SUM(amount) FROM public.casino_transactions ct WHERE ct.user_id=w.user_id),0)
  FROM public.casino_wallets w
  ON CONFLICT (user_id) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END; $$;


--
-- Name: rpc_treasury_approve(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_treasury_approve(p_hold_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_hold public.payout_holds%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_hold FROM public.payout_holds WHERE id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_hold.status <> 'pending' THEN RAISE EXCEPTION 'NOT_PENDING: %', v_hold.status; END IF;

  PERFORM public.apply_ledger_entry(
    v_hold.user_id, v_hold.amount, 'win', v_hold.reference_id,
    'treasury_approve_' || p_hold_id::text,
    format('Treasury approved %s payout', v_hold.hold_type),
    v_hold.hold_type
  );

  UPDATE public.payout_holds
  SET status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
  WHERE id = p_hold_id;

  RETURN jsonb_build_object('success', true, 'hold_id', p_hold_id, 'credited', v_hold.amount);
END;
$$;


--
-- Name: rpc_treasury_reject(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_treasury_reject(p_hold_id uuid, p_reason text DEFAULT 'suspicious_activity'::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_hold public.payout_holds%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_hold FROM public.payout_holds WHERE id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_hold.status <> 'pending' THEN RAISE EXCEPTION 'NOT_PENDING'; END IF;

  UPDATE public.payout_holds
  SET status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
      review_note = p_reason
  WHERE id = p_hold_id;

  RETURN jsonb_build_object('success', true, 'hold_id', p_hold_id, 'status', 'rejected');
END;
$$;


--
-- Name: rpc_trip_breaker(text, text, jsonb, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_trip_breaker(p_scope text, p_reason text, p_metadata jsonb DEFAULT '{}'::jsonb, p_auto_reset_minutes integer DEFAULT NULL::integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_actor text := COALESCE(auth.uid()::text, 'system');
BEGIN
  INSERT INTO public.engine_circuit_breakers (scope, state, reason, tripped_at, tripped_by, auto_reset_at, metadata, updated_at)
  VALUES (p_scope, 'open', p_reason, now(), v_actor,
          CASE WHEN p_auto_reset_minutes IS NOT NULL THEN now() + (p_auto_reset_minutes||' minutes')::interval END,
          p_metadata, now())
  ON CONFLICT (scope) DO UPDATE SET
    state='open',
    reason=EXCLUDED.reason,
    tripped_at=now(),
    tripped_by=v_actor,
    auto_reset_at=EXCLUDED.auto_reset_at,
    metadata=EXCLUDED.metadata,
    updated_at=now();

  INSERT INTO public.audit_logs (event_type, source, event_details)
  VALUES ('breaker_tripped', p_scope, jsonb_build_object('reason', p_reason, 'metadata', p_metadata));
END $$;


--
-- Name: rpc_user_stats(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_user_stats(_user_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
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


--
-- Name: rpc_verify_ledger_chain(uuid, bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rpc_verify_ledger_chain(p_user_id uuid, p_from_seq bigint DEFAULT 0) RETURNS TABLE(total_checked bigint, divergence_seq bigint, expected_hash text, stored_hash text, head_hash text, head_seq bigint)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_row record; v_prev text := ''; v_recomputed text; v_payload text; v_count bigint := 0;
        v_div_seq bigint := NULL; v_exp text := NULL; v_stored text := NULL;
        v_head_hash text; v_head_seq bigint;
BEGIN
  IF NOT has_role(auth.uid(), 'admin'::app_role) THEN RAISE EXCEPTION 'admin only'; END IF;
  IF p_from_seq > 0 THEN
    SELECT row_hash INTO v_prev FROM public.casino_transactions
      WHERE user_id = p_user_id AND chain_seq = p_from_seq - 1;
    v_prev := coalesce(v_prev,'');
  END IF;
  FOR v_row IN SELECT * FROM public.casino_transactions
    WHERE user_id = p_user_id AND chain_seq >= p_from_seq ORDER BY chain_seq ASC LOOP
    v_count := v_count + 1;
    v_payload := v_prev || '|' || v_row.user_id::text || '|' || v_row.type || '|' || v_row.amount::text || '|' ||
                 coalesce(v_row.balance_after::text,'') || '|' || coalesce(v_row.idempotency_key,'') || '|' ||
                 coalesce(v_row.engine,'') || '|' || v_row.chain_seq::text;
    v_recomputed := encode(digest(v_payload, 'sha256'), 'hex');
    IF v_recomputed IS DISTINCT FROM v_row.row_hash AND v_div_seq IS NULL THEN
      v_div_seq := v_row.chain_seq; v_exp := v_recomputed; v_stored := v_row.row_hash; EXIT;
    END IF;
    v_prev := v_row.row_hash;
  END LOOP;
  SELECT last_hash, last_seq INTO v_head_hash, v_head_seq FROM public.ledger_chain_heads WHERE user_id = p_user_id;
  total_checked := v_count; divergence_seq := v_div_seq; expected_hash := v_exp; stored_hash := v_stored;
  head_hash := v_head_hash; head_seq := v_head_seq;
  RETURN NEXT;
END; $$;


--
-- Name: settle_sports_bets(uuid, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.settle_sports_bets(p_fixture_id uuid, p_home_score integer, p_away_score integer) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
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
$_$;


--
-- Name: sync_casino_bet_from_session(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sync_casino_bet_from_session() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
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


--
-- Name: tg_audit_casino_bets(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_audit_casino_bets() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
  VALUES (NEW.user_id,
    CASE WHEN NEW.is_win THEN 'bet_won' ELSE 'bet_lost' END,
    jsonb_build_object('bet_id',NEW.id,'game_type',NEW.game_type,'multiplier',NEW.multiplier,'payout',NEW.payout),
    NEW.bet_amount, 'trigger');
  RETURN NEW;
END $$;


--
-- Name: tg_audit_casino_wallets(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_audit_casino_wallets() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF abs(COALESCE(NEW.balance,0) - COALESCE(OLD.balance,0)) > 0.01 THEN
    INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
    VALUES (NEW.user_id, 'balance_changed',
      jsonb_build_object('before',OLD.balance,'after',NEW.balance,'currency',NEW.currency),
      NEW.balance - OLD.balance, 'trigger');
  END IF;
  RETURN NEW;
END $$;


--
-- Name: tg_audit_crypto_deposits(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_audit_crypto_deposits() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF TG_OP = 'INSERT' OR (TG_OP='UPDATE' AND NEW.status IS DISTINCT FROM OLD.status) THEN
    INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
    VALUES (NEW.user_id, 'deposit',
      jsonb_build_object('id',NEW.id,'chain',NEW.chain,'tx_hash',NEW.tx_hash,'status',NEW.status),
      NEW.amount, 'trigger');
  END IF;
  RETURN NEW;
END $$;


--
-- Name: tg_audit_crypto_withdrawals(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_audit_crypto_withdrawals() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
    VALUES (NEW.user_id, 'withdrawal_request',
      jsonb_build_object('id',NEW.id,'chain',NEW.chain,'to_address',NEW.to_address),
      NEW.amount, 'trigger');
  ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.audit_logs (user_id, event_type, event_details, amount, source)
    VALUES (NEW.user_id,
      CASE WHEN NEW.status = 'approved' THEN 'withdrawal_approved'
           WHEN NEW.status = 'rejected' THEN 'withdrawal_rejected'
           ELSE 'withdrawal_status_changed' END,
      jsonb_build_object('id',NEW.id,'status',NEW.status,'old_status',OLD.status), NEW.amount, 'trigger');
  END IF;
  RETURN NEW;
END $$;


--
-- Name: tg_audit_profiles(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_audit_profiles() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_changes jsonb := '{}'::jsonb;
BEGIN
  IF NEW.full_name IS DISTINCT FROM OLD.full_name THEN
    v_changes := v_changes || jsonb_build_object('full_name', jsonb_build_array(OLD.full_name, NEW.full_name));
  END IF;
  IF NEW.avatar_url IS DISTINCT FROM OLD.avatar_url THEN
    v_changes := v_changes || jsonb_build_object('avatar_url', true);
  END IF;
  IF NEW.telegram_chat_id IS DISTINCT FROM OLD.telegram_chat_id THEN
    v_changes := v_changes || jsonb_build_object('telegram_linked', NEW.telegram_chat_id IS NOT NULL);
  END IF;
  IF v_changes <> '{}'::jsonb THEN
    INSERT INTO public.audit_logs (user_id, event_type, event_details, source)
    VALUES (NEW.id, 'profile_updated', v_changes, 'trigger');
  END IF;
  RETURN NEW;
END $$;


--
-- Name: tg_block_ledger_mutation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_block_ledger_mutation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  RAISE EXCEPTION 'casino_transactions is append-only (% blocked)', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$;


--
-- Name: tg_ledger_chain_compute(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_ledger_chain_compute() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'extensions'
    AS $$
DECLARE v_prev_hash text; v_prev_seq bigint; v_payload text;
BEGIN
  IF current_setting('app.ledger_engine', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'casino_transactions inserts must go through apply_ledger_entry';
  END IF;
  INSERT INTO public.ledger_chain_heads(user_id) VALUES (NEW.user_id) ON CONFLICT (user_id) DO NOTHING;
  SELECT last_hash, last_seq INTO v_prev_hash, v_prev_seq
    FROM public.ledger_chain_heads WHERE user_id = NEW.user_id FOR UPDATE;
  NEW.prev_hash := v_prev_hash;
  NEW.chain_seq := v_prev_seq + 1;
  v_payload := coalesce(v_prev_hash,'') || '|' || NEW.user_id::text || '|' || NEW.type || '|' ||
               NEW.amount::text || '|' || coalesce(NEW.balance_after::text,'') || '|' ||
               coalesce(NEW.idempotency_key,'') || '|' || coalesce(NEW.engine,'') || '|' || NEW.chain_seq::text;
  NEW.row_hash := encode(extensions.digest(v_payload, 'sha256'), 'hex');
  UPDATE public.ledger_chain_heads SET last_hash = NEW.row_hash, last_seq = NEW.chain_seq, updated_at = now()
   WHERE user_id = NEW.user_id;
  RETURN NEW;
END; $$;


--
-- Name: tg_profiles_block_sensitive_self_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_profiles_block_sensitive_self_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;
  IF NEW.kyc_status IS DISTINCT FROM OLD.kyc_status
     OR NEW.account_status IS DISTINCT FROM OLD.account_status
     OR NEW.email_verified IS DISTINCT FROM OLD.email_verified
     OR NEW.phone_verified IS DISTINCT FROM OLD.phone_verified
     OR NEW.two_factor_enabled IS DISTINCT FROM OLD.two_factor_enabled
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.id IS DISTINCT FROM OLD.id
  THEN
    RAISE EXCEPTION 'Cannot modify protected profile fields';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: tg_telegram_channels_touch(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_telegram_channels_touch() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


--
-- Name: tg_trading_positions_block_settlement_updates(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_trading_positions_block_settlement_updates() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  -- service role / admins / settlement RPCs can update anything
  IF auth.uid() IS NULL
     OR public.has_role(auth.uid(), 'admin')
     OR current_setting('request.is_settlement', true) = '1'
  THEN
    RETURN NEW;
  END IF;

  IF NEW.closed_price IS DISTINCT FROM OLD.closed_price
     OR NEW.realized_pnl IS DISTINCT FROM OLD.realized_pnl
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.liquidation_price IS DISTINCT FROM OLD.liquidation_price
     OR NEW.closed_at IS DISTINCT FROM OLD.closed_at
     OR NEW.entry_price IS DISTINCT FROM OLD.entry_price
     OR NEW.size IS DISTINCT FROM OLD.size
     OR NEW.leverage IS DISTINCT FROM OLD.leverage
     OR NEW.margin IS DISTINCT FROM OLD.margin
     OR NEW.position_type IS DISTINCT FROM OLD.position_type
     OR NEW.symbol IS DISTINCT FROM OLD.symbol
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
  THEN
    RAISE EXCEPTION 'Only stop_loss and take_profit can be modified by users';
  END IF;

  RETURN NEW;
END;
$$;


--
-- Name: tg_validate_chat_username(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_validate_chat_username() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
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


--
-- Name: tg_welcome_notification(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_welcome_notification() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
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


--
-- Name: unlink_telegram(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.unlink_telegram() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  UPDATE public.profiles
     SET telegram_chat_id = NULL, updated_at = now()
   WHERE id = auth.uid();
END;
$$;


--
-- Name: update_casino_balance(uuid, numeric, text, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_casino_balance(p_user_id uuid, p_amount numeric, p_type text, p_reference_id uuid DEFAULT NULL::uuid, p_description text DEFAULT NULL::text) RETURNS numeric
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_balance_before DECIMAL;
  v_balance_after DECIMAL;
BEGIN
  SELECT balance INTO v_balance_before
  FROM public.casino_wallets
  WHERE user_id = p_user_id AND currency = 'USDT'
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.casino_wallets (user_id, balance, currency)
    VALUES (p_user_id, 0, 'USDT');
    v_balance_before := 0;
  END IF;

  v_balance_after := v_balance_before + p_amount;

  IF v_balance_after < 0 THEN
    RAISE EXCEPTION 'Insufficient balance';
  END IF;

  UPDATE public.casino_wallets
  SET balance = v_balance_after,
      total_wagered = CASE WHEN p_type = 'bet' THEN total_wagered + ABS(p_amount) ELSE total_wagered END,
      total_won = CASE WHEN p_type = 'win' THEN total_won + p_amount ELSE total_won END,
      total_deposited = CASE WHEN p_type = 'deposit' THEN COALESCE(total_deposited,0) + p_amount ELSE total_deposited END
  WHERE user_id = p_user_id AND currency = 'USDT';

  INSERT INTO public.casino_transactions (user_id, type, amount, currency, reference_id, balance_before, balance_after, description)
  VALUES (p_user_id, p_type, p_amount, 'USDT', p_reference_id, v_balance_before, v_balance_after, p_description);

  RETURN v_balance_after;
END;
$$;


--
-- Name: update_client_seed(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_client_seed(p_new_seed text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_new_seed IS NULL OR length(p_new_seed) = 0 OR length(p_new_seed) > 200 THEN
    RAISE EXCEPTION 'Invalid client seed';
  END IF;
  UPDATE public.fair_seeds
  SET client_seed = p_new_seed
  WHERE user_id = auth.uid() AND is_active = true;
END;
$$;


--
-- Name: update_updated_at_column(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_updated_at_column() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


--
-- Name: update_wallet_balance(uuid, numeric, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_wallet_balance(p_user_id uuid, p_amount numeric, p_type text, p_description text DEFAULT NULL::text) RETURNS numeric
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_balance NUMERIC;
BEGIN
  SELECT balance INTO v_balance FROM public.wallets WHERE user_id = p_user_id FOR UPDATE;
  
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wallet not found';
  END IF;
  
  IF v_balance + p_amount < 0 THEN
    RAISE EXCEPTION 'Insufficient balance';
  END IF;
  
  UPDATE public.wallets SET balance = balance + p_amount, updated_at = now() WHERE user_id = p_user_id;
  
  INSERT INTO public.wallet_transactions (user_id, amount, type, status, description)
  VALUES (p_user_id, ABS(p_amount), p_type, 'success', p_description);
  
  RETURN v_balance + p_amount;
END;
$$;


--
-- Name: upsert_my_rg_settings(numeric, numeric, integer, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.upsert_my_rg_settings(p_daily_deposit numeric, p_daily_loss numeric, p_session_minutes integer, p_self_excluded_until timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  INSERT INTO public.casino_settings(user_id, daily_deposit_limit, daily_loss_limit, session_time_limit, self_excluded_until)
  VALUES (auth.uid(), p_daily_deposit, p_daily_loss, p_session_minutes, p_self_excluded_until)
  ON CONFLICT (user_id) DO UPDATE
    SET daily_deposit_limit = EXCLUDED.daily_deposit_limit,
        daily_loss_limit = EXCLUDED.daily_loss_limit,
        session_time_limit = EXCLUDED.session_time_limit,
        self_excluded_until = EXCLUDED.self_excluded_until,
        updated_at = now();
END $$;


--
-- Name: upsert_sports_fixture(text, text, text, text, text, timestamp with time zone, numeric, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.upsert_sports_fixture(p_external_id text, p_sport text, p_league text, p_home_team text, p_away_team text, p_start_time timestamp with time zone, p_home_odds numeric, p_draw_odds numeric, p_away_odds numeric) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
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


--
-- Name: upsert_vault_secret(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.upsert_vault_secret(p_name text, p_value text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'vault'
    AS $$
DECLARE
  v_id uuid;
BEGIN
  SELECT id INTO v_id FROM vault.secrets WHERE name = p_name;
  IF v_id IS NULL THEN
    PERFORM vault.create_secret(p_value, p_name, 'managed by app');
  ELSE
    PERFORM vault.update_secret(v_id, p_value, p_name, 'managed by app');
  END IF;
END;
$$;


--
-- Name: validate_admin_pin_session(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_admin_pin_session(p_token uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v_ok boolean;
BEGIN
  IF auth.uid() IS NULL OR p_token IS NULL THEN
    RETURN false;
  END IF;
  SELECT EXISTS(
    SELECT 1 FROM public.admin_pin_sessions
    WHERE token = p_token AND user_id = auth.uid() AND expires_at > now()
  ) INTO v_ok;
  RETURN v_ok;
END;
$$;


--
-- Name: validate_casino_wallet_balance(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_casino_wallet_balance() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NEW.balance < 0 THEN
    RAISE EXCEPTION 'Balance cannot be negative';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: validate_game_session(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_game_session() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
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
$$;


--
-- Name: admin_casino_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_casino_config (
    id text DEFAULT 'default'::text NOT NULL,
    house_edge_crash numeric DEFAULT 4.0 NOT NULL,
    house_edge_mines numeric DEFAULT 3.0 NOT NULL,
    house_edge_plinko numeric DEFAULT 3.5 NOT NULL,
    house_edge_dice numeric DEFAULT 2.0 NOT NULL,
    house_edge_coinflip numeric DEFAULT 2.0 NOT NULL,
    house_edge_limbo numeric DEFAULT 3.0 NOT NULL,
    house_edge_wheel numeric DEFAULT 4.0 NOT NULL,
    house_edge_keno numeric DEFAULT 5.0 NOT NULL,
    house_edge_hilo numeric DEFAULT 3.0 NOT NULL,
    min_bet numeric DEFAULT 0.10 NOT NULL,
    max_bet numeric DEFAULT 10000 NOT NULL,
    withdrawal_fee numeric DEFAULT 1.0 NOT NULL,
    min_withdrawal numeric DEFAULT 10 NOT NULL,
    max_withdrawal numeric DEFAULT 50000 NOT NULL,
    auto_approve_threshold numeric DEFAULT 100 NOT NULL,
    game_enabled_crash boolean DEFAULT true NOT NULL,
    game_enabled_mines boolean DEFAULT true NOT NULL,
    game_enabled_plinko boolean DEFAULT true NOT NULL,
    game_enabled_dice boolean DEFAULT true NOT NULL,
    game_enabled_coinflip boolean DEFAULT true NOT NULL,
    game_enabled_limbo boolean DEFAULT true NOT NULL,
    game_enabled_wheel boolean DEFAULT true NOT NULL,
    game_enabled_keno boolean DEFAULT true NOT NULL,
    game_enabled_hilo boolean DEFAULT true NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    platform_wallet_address text DEFAULT ''::text,
    maintenance_mode boolean DEFAULT false NOT NULL,
    min_deposit numeric DEFAULT 10 NOT NULL,
    max_deposit numeric DEFAULT 100000 NOT NULL,
    did_presenter_id text DEFAULT 'amy-Aq6OmGZnMt'::text,
    did_voice_id text DEFAULT 'en-US-JennyNeural'::text,
    ai_coach_enabled boolean DEFAULT false NOT NULL,
    platform_tron_address text DEFAULT ''::text,
    platform_upi_id text DEFAULT ''::text,
    inr_usdt_rate numeric DEFAULT 86 NOT NULL
);


--
-- Name: admin_financial_actions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_financial_actions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    admin_id uuid NOT NULL,
    action text NOT NULL,
    target_user_id uuid,
    target_ref text,
    before_state jsonb,
    after_state jsonb,
    reason text,
    ip text,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: admin_login_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_login_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    attempted_at timestamp with time zone DEFAULT now() NOT NULL,
    success boolean DEFAULT false NOT NULL,
    ip_address text
);


--
-- Name: admin_pin_credentials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_pin_credentials (
    id text DEFAULT 'default'::text NOT NULL,
    pin_hash text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: admin_pin_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_pin_sessions (
    token uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '08:00:00'::interval) NOT NULL
);


--
-- Name: ai_audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_audit_log (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    caller_fn text NOT NULL,
    provider text NOT NULL,
    model text NOT NULL,
    status integer NOT NULL,
    latency_ms integer NOT NULL,
    prompt_tokens integer,
    completion_tokens integer,
    total_tokens integer,
    user_id uuid,
    request_id text,
    error text,
    fallback_used boolean DEFAULT false NOT NULL
);


--
-- Name: ai_audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.ai_audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ai_audit_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.ai_audit_log_id_seq OWNED BY public.ai_audit_log.id;


--
-- Name: anomaly_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.anomaly_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    rule text NOT NULL,
    severity text NOT NULL,
    scope text,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    action_taken text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT anomaly_events_severity_check CHECK ((severity = ANY (ARRAY['info'::text, 'warn'::text, 'critical'::text])))
);


--
-- Name: bank_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bank_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_holder_name text NOT NULL,
    bank_name text NOT NULL,
    account_number text NOT NULL,
    routing_number text,
    swift_code text,
    iban text,
    account_type text DEFAULT 'checking'::text NOT NULL,
    currency text DEFAULT 'USD'::text NOT NULL,
    is_verified boolean DEFAULT false,
    is_primary boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    method_type text DEFAULT 'bank_account'::text NOT NULL,
    paypal_email text,
    wise_email text,
    wechat_id text,
    country_code text,
    western_union_mtcn text,
    moneygram_ref text,
    skrill_email text,
    neteller_email text,
    perfect_money_account text,
    forex_broker_account text,
    forex_broker_name text,
    CONSTRAINT bank_accounts_method_type_check CHECK ((method_type = ANY (ARRAY['bank_account'::text, 'paypal'::text, 'wise'::text, 'wechat'::text, 'cash_deposit'::text, 'machine_deposit'::text, 'atm_iban_deposit'::text, 'p2p'::text]))),
    CONSTRAINT valid_method_type CHECK ((method_type = ANY (ARRAY['bank_account'::text, 'paypal'::text, 'wise'::text, 'wechat'::text])))
);


--
-- Name: COLUMN bank_accounts.currency; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bank_accounts.currency IS 'Supports USD, EUR, GBP, AED, CNY, JPY, AUD, CAD, CHF, SGD, HKD, and more';


--
-- Name: COLUMN bank_accounts.western_union_mtcn; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bank_accounts.western_union_mtcn IS 'Western Union Money Transfer Control Number';


--
-- Name: COLUMN bank_accounts.moneygram_ref; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bank_accounts.moneygram_ref IS 'MoneyGram reference number';


--
-- Name: COLUMN bank_accounts.skrill_email; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bank_accounts.skrill_email IS 'Skrill account email';


--
-- Name: COLUMN bank_accounts.neteller_email; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bank_accounts.neteller_email IS 'Neteller account email';


--
-- Name: COLUMN bank_accounts.perfect_money_account; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bank_accounts.perfect_money_account IS 'Perfect Money account ID';


--
-- Name: COLUMN bank_accounts.forex_broker_account; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bank_accounts.forex_broker_account IS 'Forex broker account number';


--
-- Name: COLUMN bank_accounts.forex_broker_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bank_accounts.forex_broker_name IS 'Forex broker name/platform';


--
-- Name: blog_posts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.blog_posts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    slug text NOT NULL,
    excerpt text,
    content text,
    category text DEFAULT 'other'::text NOT NULL,
    cover_image_url text,
    status text DEFAULT 'draft'::text NOT NULL,
    author_id uuid,
    published_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: bonus_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bonus_claims (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    amount numeric NOT NULL,
    wagering_req numeric NOT NULL,
    wagered_so_far numeric DEFAULT 0 NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    claimed_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone
);


--
-- Name: c7_cards_games; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.c7_cards_games (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    bet_amount numeric(20,8) NOT NULL,
    payout numeric(20,8) DEFAULT 0 NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    state jsonb NOT NULL,
    server_seed text NOT NULL,
    server_seed_hashed text NOT NULL,
    client_seed text NOT NULL,
    nonce integer DEFAULT 0 NOT NULL,
    winner_seat integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    settled_at timestamp with time zone,
    idempotency_key text NOT NULL,
    CONSTRAINT c7_cards_games_bet_amount_check CHECK ((bet_amount > (0)::numeric)),
    CONSTRAINT c7_cards_games_status_check CHECK ((status = ANY (ARRAY['active'::text, 'settled'::text, 'abandoned'::text])))
);


--
-- Name: c7_cards_games_safe; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.c7_cards_games_safe WITH (security_invoker='true') AS
 SELECT id,
    user_id,
    bet_amount,
    payout,
    status,
    state,
    server_seed_hashed,
    client_seed,
    nonce,
    winner_seat,
        CASE
            WHEN (status = 'settled'::text) THEN server_seed
            ELSE NULL::text
        END AS server_seed,
    created_at,
    settled_at
   FROM public.c7_cards_games;


--
-- Name: casino_bets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_bets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    user_id uuid NOT NULL,
    game_type text NOT NULL,
    bet_amount numeric(20,8) NOT NULL,
    multiplier numeric(10,4),
    payout numeric(20,8) DEFAULT 0,
    profit numeric(20,8) DEFAULT 0,
    result jsonb DEFAULT '{}'::jsonb,
    is_win boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    tx_code text DEFAULT public.gen_tx_code() NOT NULL
);

ALTER TABLE ONLY public.casino_bets REPLICA IDENTITY FULL;


--
-- Name: casino_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    type text NOT NULL,
    amount numeric(20,8) NOT NULL,
    currency text DEFAULT 'USDT'::text,
    reference_id uuid,
    balance_before numeric(20,8),
    balance_after numeric(20,8),
    description text,
    created_at timestamp with time zone DEFAULT now(),
    tx_code text DEFAULT public.gen_tx_code() NOT NULL,
    idempotency_key text,
    game_type text,
    engine text DEFAULT 'v1'::text NOT NULL,
    chain_seq bigint,
    prev_hash text,
    row_hash text
);

ALTER TABLE ONLY public.casino_transactions REPLICA IDENTITY FULL;


--
-- Name: casino_wallets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casino_wallets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    balance numeric(20,8) DEFAULT 0 NOT NULL,
    currency text DEFAULT 'USDT'::text NOT NULL,
    total_deposited numeric(20,8) DEFAULT 0,
    total_withdrawn numeric(20,8) DEFAULT 0,
    total_wagered numeric(20,8) DEFAULT 0,
    total_won numeric(20,8) DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    locked_balance numeric DEFAULT 0 NOT NULL,
    quarantine boolean DEFAULT false NOT NULL,
    quarantine_reason text,
    quarantined_at timestamp with time zone,
    CONSTRAINT casino_wallets_balance_non_negative CHECK ((balance >= (0)::numeric)),
    CONSTRAINT casino_wallets_balance_nonneg CHECK ((balance >= (0)::numeric)),
    CONSTRAINT casino_wallets_locked_balance_check CHECK ((locked_balance >= (0)::numeric))
);

ALTER TABLE ONLY public.casino_wallets REPLICA IDENTITY FULL;


--
-- Name: ccavenue_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ccavenue_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id text NOT NULL,
    user_id uuid NOT NULL,
    amount numeric NOT NULL,
    currency text DEFAULT 'INR'::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    tracking_id text,
    response_data jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    CONSTRAINT ccavenue_orders_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT ccavenue_orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'success'::text, 'failed'::text, 'aborted'::text])))
);


--
-- Name: chat_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    username text NOT NULL,
    message text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chat_messages_message_check CHECK (((length(message) >= 1) AND (length(message) <= 500)))
);

ALTER TABLE ONLY public.chat_messages REPLICA IDENTITY FULL;


--
-- Name: containment_thresholds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.containment_thresholds (
    key text NOT NULL,
    value numeric NOT NULL,
    notes text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid
);


--
-- Name: convergence_diffs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.convergence_diffs (
    id bigint NOT NULL,
    rule_name text NOT NULL,
    severity text NOT NULL,
    user_id uuid,
    entity_ref text,
    expected numeric,
    actual numeric,
    diff numeric,
    details jsonb DEFAULT '{}'::jsonb,
    reconcile_run_id bigint,
    detected_at timestamp with time zone DEFAULT now() NOT NULL,
    resolved_at timestamp with time zone,
    acknowledged boolean DEFAULT false NOT NULL,
    acknowledged_at timestamp with time zone,
    acknowledged_note text,
    CONSTRAINT convergence_diffs_severity_check CHECK ((severity = ANY (ARRAY['INFO'::text, 'WARNING'::text, 'CRITICAL'::text])))
);


--
-- Name: convergence_diffs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.convergence_diffs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: convergence_diffs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.convergence_diffs_id_seq OWNED BY public.convergence_diffs.id;


--
-- Name: crash_bets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.crash_bets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    round_id uuid NOT NULL,
    user_id uuid NOT NULL,
    bet_amount numeric(20,8) NOT NULL,
    auto_cashout numeric(10,4),
    cashout_at numeric(10,4),
    payout numeric(20,8) DEFAULT 0,
    status text DEFAULT 'pending'::text,
    created_at timestamp with time zone DEFAULT now()
);

ALTER TABLE ONLY public.crash_bets REPLICA IDENTITY FULL;


--
-- Name: crash_rounds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.crash_rounds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    round_number integer NOT NULL,
    crash_point numeric(10,4) NOT NULL,
    server_seed text NOT NULL,
    server_seed_hash text NOT NULL,
    status text DEFAULT 'waiting'::text NOT NULL,
    started_at timestamp with time zone,
    crashed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now()
);

ALTER TABLE ONLY public.crash_rounds REPLICA IDENTITY FULL;


--
-- Name: crash_rounds_round_number_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.crash_rounds_round_number_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: crash_rounds_round_number_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.crash_rounds_round_number_seq OWNED BY public.crash_rounds.round_number;


--
-- Name: crypto_deposits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.crypto_deposits (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    chain text NOT NULL,
    deposit_address text NOT NULL,
    amount numeric,
    tx_hash text,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    confirmed_at timestamp with time zone,
    credited_at timestamp with time zone,
    tx_code text DEFAULT public.gen_tx_code() NOT NULL
);


--
-- Name: crypto_withdrawals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.crypto_withdrawals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    chain text NOT NULL,
    to_address text NOT NULL,
    amount numeric NOT NULL,
    fee numeric DEFAULT 1.0 NOT NULL,
    net_amount numeric GENERATED ALWAYS AS ((amount - fee)) STORED,
    tx_hash text,
    status text DEFAULT 'pending'::text NOT NULL,
    reviewed_by uuid,
    review_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    tx_code text DEFAULT public.gen_tx_code() NOT NULL,
    idempotency_key text
);


--
-- Name: daily_bonus_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.daily_bonus_claims (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    claimed_at timestamp with time zone DEFAULT now() NOT NULL,
    claim_date date DEFAULT ((now() AT TIME ZONE 'UTC'::text))::date NOT NULL,
    streak_day integer DEFAULT 1 NOT NULL,
    amount numeric NOT NULL
);


--
-- Name: deposit_monitors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.deposit_monitors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    chain text NOT NULL,
    tx_hash text,
    amount numeric,
    confirmations integer DEFAULT 0 NOT NULL,
    required_confirmations integer DEFAULT 6 NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    deposit_address text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    credited_at timestamp with time zone,
    CONSTRAINT deposit_monitors_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'confirming'::text, 'confirmed'::text, 'credited'::text, 'failed'::text])))
);


--
-- Name: deposit_scan_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.deposit_scan_state (
    chain text NOT NULL,
    last_scanned_block bigint DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dual_path_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dual_path_log (
    id bigint NOT NULL,
    route text NOT NULL,
    engine text NOT NULL,
    user_id uuid,
    status text NOT NULL,
    duration_ms integer,
    request_id text,
    payload_hash text,
    error_code text,
    details jsonb DEFAULT '{}'::jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dual_path_log_engine_check CHECK ((engine = ANY (ARRAY['v1'::text, 'v2'::text, 'shadow'::text]))),
    CONSTRAINT dual_path_log_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'error'::text, 'rate_limited'::text, 'idempotent_hit'::text])))
);


--
-- Name: dual_path_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.dual_path_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: dual_path_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.dual_path_log_id_seq OWNED BY public.dual_path_log.id;


--
-- Name: email_otps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_otps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    code_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: email_send_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_send_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    message_id text,
    template_name text NOT NULL,
    recipient_email text NOT NULL,
    status text NOT NULL,
    error_message text,
    metadata jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT email_send_log_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'suppressed'::text, 'failed'::text, 'bounced'::text, 'complained'::text, 'dlq'::text])))
);


--
-- Name: email_send_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_send_state (
    id integer DEFAULT 1 NOT NULL,
    retry_after_until timestamp with time zone,
    batch_size integer DEFAULT 10 NOT NULL,
    send_delay_ms integer DEFAULT 200 NOT NULL,
    auth_email_ttl_minutes integer DEFAULT 15 NOT NULL,
    transactional_email_ttl_minutes integer DEFAULT 60 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT email_send_state_id_check CHECK ((id = 1))
);


--
-- Name: email_unsubscribe_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_unsubscribe_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    token text NOT NULL,
    email text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    used_at timestamp with time zone
);


--
-- Name: engine_circuit_breakers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.engine_circuit_breakers (
    scope text NOT NULL,
    state text DEFAULT 'closed'::text NOT NULL,
    reason text,
    tripped_at timestamp with time zone,
    tripped_by text,
    auto_reset_at timestamp with time zone,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT engine_circuit_breakers_state_check CHECK ((state = ANY (ARRAY['closed'::text, 'half_open'::text, 'open'::text])))
);


--
-- Name: fair_seeds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fair_seeds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    server_seed text NOT NULL,
    server_seed_hash text NOT NULL,
    client_seed text DEFAULT 'default'::text NOT NULL,
    nonce integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true,
    revealed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: fiat_topups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fiat_topups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    stripe_session_id text,
    amount_usd numeric NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    credited_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fiat_topups_amount_usd_check CHECK ((amount_usd > (0)::numeric))
);


--
-- Name: game_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.game_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    game_type text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    server_seed text NOT NULL,
    server_seed_hash text NOT NULL,
    client_seed text DEFAULT 'default'::text NOT NULL,
    nonce integer DEFAULT 0 NOT NULL,
    bet_amount numeric(20,8) NOT NULL,
    currency text DEFAULT 'USDT'::text NOT NULL,
    multiplier numeric(10,4),
    payout numeric(20,8) DEFAULT 0,
    profit numeric(20,8) DEFAULT 0,
    game_data jsonb DEFAULT '{}'::jsonb,
    created_at timestamp with time zone DEFAULT now(),
    completed_at timestamp with time zone
);

ALTER TABLE ONLY public.game_sessions REPLICA IDENTITY FULL;


--
-- Name: geo_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.geo_settings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    country_code text NOT NULL,
    country_name text NOT NULL,
    is_blocked boolean DEFAULT false NOT NULL,
    currency text DEFAULT 'USD'::text NOT NULL,
    language text DEFAULT 'EN'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: idempotency_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.idempotency_keys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    endpoint text NOT NULL,
    key text NOT NULL,
    status_code integer DEFAULT 200 NOT NULL,
    response jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ip_blocklist; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ip_blocklist (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ip_address text NOT NULL,
    reason text,
    blocked_by uuid,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: jackpot_wins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jackpot_wins (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    tier text NOT NULL,
    amount numeric NOT NULL,
    game_type text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.jackpot_wins REPLICA IDENTITY FULL;


--
-- Name: jackpots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jackpots (
    id text NOT NULL,
    label text NOT NULL,
    amount numeric DEFAULT 0 NOT NULL,
    contribution_rate numeric DEFAULT 0.005 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.jackpots REPLICA IDENTITY FULL;


--
-- Name: jvc_investments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jvc_investments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    pool_id uuid NOT NULL,
    amount numeric(20,2) NOT NULL,
    shares numeric(20,8) NOT NULL,
    invested_at timestamp with time zone DEFAULT now()
);


--
-- Name: jvc_pools; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jvc_pools (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    description text,
    total_value numeric(20,2) NOT NULL,
    apy numeric(5,2) NOT NULL,
    participants integer DEFAULT 0,
    min_investment numeric(20,2),
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT jvc_pools_status_check CHECK ((status = ANY (ARRAY['active'::text, 'closed'::text, 'completed'::text])))
);


--
-- Name: kyc_submissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kyc_submissions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    full_name text NOT NULL,
    date_of_birth date NOT NULL,
    country text NOT NULL,
    document_type text NOT NULL,
    document_number text NOT NULL,
    document_front_path text,
    document_back_path text,
    selfie_path text,
    status text DEFAULT 'pending'::text NOT NULL,
    review_note text,
    reviewed_by uuid,
    submitted_at timestamp with time zone DEFAULT now() NOT NULL,
    reviewed_at timestamp with time zone
);


--
-- Name: ledger_chain_heads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ledger_chain_heads (
    user_id uuid NOT NULL,
    last_seq bigint DEFAULT 0 NOT NULL,
    last_hash text DEFAULT '0000000000000000000000000000000000000000000000000000000000000000'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: mines_games; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mines_games (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    bet_amount numeric NOT NULL,
    mines_count integer NOT NULL,
    mine_positions integer[] NOT NULL,
    revealed_tiles integer[] DEFAULT '{}'::integer[] NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    server_seed text NOT NULL,
    client_seed text NOT NULL,
    nonce integer NOT NULL,
    multiplier numeric DEFAULT 1.0 NOT NULL,
    payout numeric,
    idempotency_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    CONSTRAINT mines_games_bet_amount_check CHECK ((bet_amount > (0)::numeric)),
    CONSTRAINT mines_games_mines_count_check CHECK (((mines_count >= 1) AND (mines_count <= 24))),
    CONSTRAINT mines_games_status_check CHECK ((status = ANY (ARRAY['active'::text, 'cashed_out'::text, 'busted'::text, 'expired'::text])))
);


--
-- Name: notification_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_reads (
    user_id uuid NOT NULL,
    notification_id uuid NOT NULL,
    read_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid,
    title text NOT NULL,
    body text NOT NULL,
    level text DEFAULT 'info'::text NOT NULL,
    link text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notifications_body_len CHECK (((char_length(body) >= 1) AND (char_length(body) <= 2000))),
    CONSTRAINT notifications_level_check CHECK ((level = ANY (ARRAY['info'::text, 'success'::text, 'warn'::text, 'error'::text]))),
    CONSTRAINT notifications_title_len CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))
);


--
-- Name: owner_withdrawals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.owner_withdrawals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    amount numeric NOT NULL,
    chain text NOT NULL,
    to_address text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    tx_hash text,
    initiated_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    note text,
    CONSTRAINT owner_withdrawals_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'completed'::text, 'failed'::text])))
);


--
-- Name: payment_gateway_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_gateway_keys (
    key text NOT NULL,
    value text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid
);


--
-- Name: payout_holds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payout_holds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    amount numeric NOT NULL,
    hold_type text NOT NULL,
    reference_id uuid,
    status text DEFAULT 'pending'::text NOT NULL,
    reviewed_by uuid,
    reviewed_at timestamp with time zone,
    review_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    release_after timestamp with time zone,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    CONSTRAINT payout_holds_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT payout_holds_hold_type_check CHECK ((hold_type = ANY (ARRAY['cashout'::text, 'withdrawal'::text, 'trade_pnl'::text, 'jackpot'::text]))),
    CONSTRAINT payout_holds_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);


--
-- Name: payout_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payout_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    method text NOT NULL,
    amount_usd numeric NOT NULL,
    fee_usd numeric DEFAULT 0 NOT NULL,
    net_usd numeric NOT NULL,
    destination jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    tx_reference text,
    flagged_reason text,
    review_note text,
    reviewed_by uuid,
    processed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payout_requests_amount_usd_check CHECK ((amount_usd > (0)::numeric)),
    CONSTRAINT payout_requests_fee_usd_check CHECK ((fee_usd >= (0)::numeric)),
    CONSTRAINT payout_requests_method_check CHECK ((method = ANY (ARRAY['paypal'::text, 'upi'::text, 'bank'::text]))),
    CONSTRAINT payout_requests_net_usd_check CHECK ((net_usd > (0)::numeric)),
    CONSTRAINT payout_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'completed'::text, 'rejected'::text, 'cancelled'::text])))
);


--
-- Name: paypal_payment_intents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paypal_payment_intents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    amount_usd numeric NOT NULL,
    paypal_order_id text,
    status text DEFAULT 'created'::text NOT NULL,
    captured_amount numeric,
    credited boolean DEFAULT false NOT NULL,
    capture_id text,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT paypal_payment_intents_amount_usd_check CHECK ((amount_usd > (0)::numeric)),
    CONSTRAINT paypal_payment_intents_status_check CHECK ((status = ANY (ARRAY['created'::text, 'captured'::text, 'failed'::text, 'cancelled'::text])))
);


--
-- Name: paypal_unmatched_payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paypal_unmatched_payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    paypal_capture_id text NOT NULL,
    paypal_order_id text,
    payer_email text,
    amount_usd numeric NOT NULL,
    raw_event jsonb NOT NULL,
    status text DEFAULT 'unmatched'::text NOT NULL,
    assigned_user_id uuid,
    resolved_by uuid,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT paypal_unmatched_payments_amount_usd_check CHECK ((amount_usd > (0)::numeric)),
    CONSTRAINT paypal_unmatched_payments_status_check CHECK ((status = ANY (ARRAY['unmatched'::text, 'assigned'::text, 'ignored'::text])))
);


--
-- Name: phone_auth_secrets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.phone_auth_secrets (
    user_id uuid NOT NULL,
    secret text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: phone_otp_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.phone_otp_codes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    phone text NOT NULL,
    code text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    verified boolean DEFAULT false NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: platform_revenue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_revenue (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    date date NOT NULL,
    total_wagered numeric DEFAULT 0 NOT NULL,
    total_payouts numeric DEFAULT 0 NOT NULL,
    ggr numeric DEFAULT 0 NOT NULL,
    withdrawal_fees numeric DEFAULT 0 NOT NULL,
    net_revenue numeric DEFAULT 0 NOT NULL,
    game_revenue jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: platform_revenue_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_revenue_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    fee_type text NOT NULL,
    user_id uuid,
    reference_id uuid,
    currency text DEFAULT 'USDT'::text NOT NULL,
    amount numeric NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: platform_wallet_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_wallet_keys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    wallet_address text NOT NULL,
    encrypted_private_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    chain text DEFAULT 'EVM'::text NOT NULL
);


--
-- Name: platform_wallets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_wallets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    wallet_type text NOT NULL,
    chain text NOT NULL,
    balance numeric DEFAULT 0 NOT NULL,
    wallet_address text,
    min_balance_alert numeric DEFAULT 1000 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    label text,
    native_balance numeric DEFAULT 0 NOT NULL,
    last_synced_at timestamp with time zone,
    onchain_balance numeric DEFAULT 0 NOT NULL,
    onchain_native_balance numeric DEFAULT 0 NOT NULL,
    onchain_synced_at timestamp with time zone,
    onchain_sync_error text,
    sync_mode text DEFAULT 'manual'::text NOT NULL,
    CONSTRAINT platform_wallets_sync_mode_check CHECK ((sync_mode = ANY (ARRAY['manual'::text, 'observe'::text, 'auto'::text]))),
    CONSTRAINT platform_wallets_wallet_type_check CHECK ((wallet_type = ANY (ARRAY['hot'::text, 'cold'::text])))
);


--
-- Name: portfolios; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.portfolios (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    token_symbol text NOT NULL,
    token_name text NOT NULL,
    amount numeric(20,8) DEFAULT 0 NOT NULL,
    average_buy_price numeric(20,8),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    email text,
    full_name text,
    avatar_url text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    phone text,
    phone_verified boolean DEFAULT false,
    email_verified boolean DEFAULT false,
    two_factor_enabled boolean DEFAULT false,
    account_status text DEFAULT 'active'::text NOT NULL,
    kyc_status text DEFAULT 'pending'::text NOT NULL,
    telegram_chat_id text,
    telegram_notifications_enabled boolean DEFAULT true NOT NULL,
    onboarding_completed boolean DEFAULT false NOT NULL,
    onboarding_step smallint DEFAULT 0 NOT NULL,
    preferred_currency text,
    referral_code text DEFAULT upper("substring"(replace((gen_random_uuid())::text, '-'::text, ''::text), 1, 8)),
    referred_by uuid,
    display_name text,
    last_login_at timestamp with time zone,
    daily_streak integer DEFAULT 0
);


--
-- Name: rate_limits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rate_limits (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    action_type text NOT NULL,
    attempt_count integer DEFAULT 1,
    window_start timestamp with time zone DEFAULT now(),
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: razorpay_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.razorpay_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    razorpay_order_id text NOT NULL,
    razorpay_payment_id text,
    amount_inr numeric(14,2) NOT NULL,
    amount_usdt numeric(20,8) NOT NULL,
    inr_per_usdt numeric(10,4) DEFAULT 83 NOT NULL,
    status text DEFAULT 'created'::text NOT NULL,
    method text,
    credited boolean DEFAULT false NOT NULL,
    credited_at timestamp with time zone,
    notes jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    currency text DEFAULT 'INR'::text NOT NULL,
    amount numeric(20,4),
    CONSTRAINT razorpay_orders_amount_inr_check CHECK ((amount_inr > (0)::numeric)),
    CONSTRAINT razorpay_orders_amount_usdt_check CHECK ((amount_usdt > (0)::numeric)),
    CONSTRAINT razorpay_orders_status_check CHECK ((status = ANY (ARRAY['created'::text, 'paid'::text, 'failed'::text, 'refunded'::text])))
);


--
-- Name: reconcile_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reconcile_runs (
    id bigint NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    duration_ms integer,
    wallets_checked integer DEFAULT 0,
    critical_count integer DEFAULT 0,
    warning_count integer DEFAULT 0,
    info_count integer DEFAULT 0,
    error text,
    summary jsonb DEFAULT '{}'::jsonb
);


--
-- Name: reconcile_runs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.reconcile_runs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: reconcile_runs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.reconcile_runs_id_seq OWNED BY public.reconcile_runs.id;


--
-- Name: referral_rewards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.referral_rewards (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    referrer_user_id uuid NOT NULL,
    referred_user_id uuid NOT NULL,
    source text DEFAULT 'telegram'::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    reward_amount numeric DEFAULT 0 NOT NULL,
    qualifying_deposit_amount numeric,
    qualified_at timestamp with time zone,
    paid_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT referral_rewards_source_check CHECK ((source = ANY (ARRAY['telegram'::text, 'web'::text, 'other'::text]))),
    CONSTRAINT referral_rewards_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'qualified'::text, 'paid'::text, 'void'::text])))
);


--
-- Name: referrals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.referrals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    referrer_id uuid NOT NULL,
    referee_id uuid NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    referrer_bonus numeric DEFAULT 5.00 NOT NULL,
    referee_bonus numeric DEFAULT 2.00 NOT NULL,
    qualified_at timestamp with time zone,
    rewarded_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT referrals_check CHECK ((referrer_id <> referee_id))
);


--
-- Name: service_inquiries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.service_inquiries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    service_id text NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    phone text,
    message text NOT NULL,
    status text DEFAULT 'pending'::text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: sports_bets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sports_bets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    fixture_id uuid NOT NULL,
    selection text NOT NULL,
    stake numeric NOT NULL,
    odds_at_bet numeric NOT NULL,
    potential_payout numeric NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    settled_at timestamp with time zone,
    payout numeric,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sports_bets_odds_at_bet_check CHECK ((odds_at_bet > (1)::numeric)),
    CONSTRAINT sports_bets_selection_check CHECK ((selection = ANY (ARRAY['home'::text, 'draw'::text, 'away'::text]))),
    CONSTRAINT sports_bets_stake_check CHECK ((stake > (0)::numeric)),
    CONSTRAINT sports_bets_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'won'::text, 'lost'::text, 'void'::text])))
);


--
-- Name: sports_fixtures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sports_fixtures (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    external_id text NOT NULL,
    sport text NOT NULL,
    league text NOT NULL,
    home_team text NOT NULL,
    away_team text NOT NULL,
    start_time timestamp with time zone NOT NULL,
    status text DEFAULT 'scheduled'::text NOT NULL,
    home_score integer,
    away_score integer,
    home_odds numeric DEFAULT 2.0 NOT NULL,
    draw_odds numeric,
    away_odds numeric DEFAULT 2.0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sports_fixtures_status_check CHECK ((status = ANY (ARRAY['scheduled'::text, 'live'::text, 'finished'::text, 'cancelled'::text])))
);


--
-- Name: stakes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stakes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    amount numeric(20,8) NOT NULL,
    reward_rate numeric(5,2) NOT NULL,
    start_date timestamp with time zone DEFAULT now(),
    end_date timestamp with time zone,
    auto_compound boolean DEFAULT false,
    total_rewards numeric(20,8) DEFAULT 0,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT stakes_status_check CHECK ((status = ANY (ARRAY['active'::text, 'completed'::text, 'cancelled'::text])))
);


--
-- Name: suppressed_emails; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.suppressed_emails (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    reason text NOT NULL,
    metadata jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT suppressed_emails_reason_check CHECK ((reason = ANY (ARRAY['unsubscribe'::text, 'bounce'::text, 'complaint'::text])))
);


--
-- Name: sweep_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sweep_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_id uuid NOT NULL,
    user_id uuid NOT NULL,
    chain text NOT NULL,
    address text NOT NULL,
    usdt_balance numeric DEFAULT 0 NOT NULL,
    action text NOT NULL,
    tx_hash text,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: sweep_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sweep_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    admin_id uuid NOT NULL,
    mode text NOT NULL,
    chains text[] NOT NULL,
    min_usdt numeric DEFAULT 1 NOT NULL,
    total_addresses integer DEFAULT 0 NOT NULL,
    total_with_balance integer DEFAULT 0 NOT NULL,
    total_usdt_found numeric DEFAULT 0 NOT NULL,
    total_usdt_swept numeric DEFAULT 0 NOT NULL,
    status text DEFAULT 'completed'::text NOT NULL,
    error text,
    summary jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sweep_runs_mode_check CHECK ((mode = ANY (ARRAY['scan'::text, 'execute'::text])))
);


--
-- Name: system_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.system_config (
    key text NOT NULL,
    value numeric NOT NULL
);


--
-- Name: telegram_channel_broadcasts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.telegram_channel_broadcasts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel_id uuid NOT NULL,
    kind text NOT NULL,
    source_ref text,
    payload jsonb NOT NULL,
    rendered_text text,
    status text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    telegram_message_id bigint,
    last_error text,
    scheduled_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT telegram_channel_broadcasts_kind_check CHECK ((kind = ANY (ARRAY['big_win'::text, 'jackpot'::text, 'promo'::text, 'leaderboard'::text, 'manual'::text]))),
    CONSTRAINT telegram_channel_broadcasts_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text, 'skipped'::text])))
);


--
-- Name: telegram_channels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.telegram_channels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel_username text NOT NULL,
    channel_chat_id text,
    display_name text,
    enabled boolean DEFAULT true NOT NULL,
    broadcast_big_wins boolean DEFAULT true NOT NULL,
    broadcast_jackpots boolean DEFAULT true NOT NULL,
    broadcast_promos boolean DEFAULT true NOT NULL,
    broadcast_leaderboard boolean DEFAULT true NOT NULL,
    big_win_threshold_usd numeric DEFAULT 50 NOT NULL,
    last_big_win_id uuid,
    last_jackpot_id uuid,
    last_promo_id uuid,
    last_leaderboard_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: telegram_dead_letter; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.telegram_dead_letter (
    id bigint NOT NULL,
    chat_id text,
    method text NOT NULL,
    payload jsonb NOT NULL,
    source text,
    last_error text,
    attempts integer DEFAULT 0 NOT NULL,
    last_status integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    replayed_at timestamp with time zone
);


--
-- Name: telegram_dead_letter_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.telegram_dead_letter_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: telegram_dead_letter_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.telegram_dead_letter_id_seq OWNED BY public.telegram_dead_letter.id;


--
-- Name: telegram_delivery_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.telegram_delivery_log (
    id bigint NOT NULL,
    chat_id text,
    method text NOT NULL,
    ok boolean NOT NULL,
    status integer,
    attempt integer DEFAULT 1 NOT NULL,
    transport text NOT NULL,
    source text,
    error text,
    latency_ms integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: telegram_delivery_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.telegram_delivery_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: telegram_delivery_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.telegram_delivery_log_id_seq OWNED BY public.telegram_delivery_log.id;


--
-- Name: telegram_link_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.telegram_link_tokens (
    token text NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '00:15:00'::interval) NOT NULL,
    used_at timestamp with time zone
);


--
-- Name: trading_positions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.trading_positions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    symbol text NOT NULL,
    position_type text NOT NULL,
    size numeric NOT NULL,
    entry_price numeric NOT NULL,
    leverage integer DEFAULT 1 NOT NULL,
    margin numeric NOT NULL,
    liquidation_price numeric NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    take_profit numeric,
    stop_loss numeric,
    closed_at timestamp with time zone,
    closed_price numeric,
    realized_pnl numeric,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT trading_positions_position_type_check CHECK ((position_type = ANY (ARRAY['long'::text, 'short'::text]))),
    CONSTRAINT trading_positions_status_check CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text, 'liquidated'::text])))
);


--
-- Name: transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    type text NOT NULL,
    from_token text,
    to_token text,
    amount numeric(20,8) NOT NULL,
    price numeric(20,8),
    fee numeric(20,8),
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT transactions_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'completed'::text, 'failed'::text]))),
    CONSTRAINT transactions_type_check CHECK ((type = ANY (ARRAY['buy'::text, 'sell'::text, 'swap'::text, 'deposit'::text, 'withdraw'::text])))
);


--
-- Name: treasury_summary; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.treasury_summary WITH (security_invoker='true') AS
 SELECT COALESCE(( SELECT sum(platform_wallets.balance) AS sum
           FROM public.platform_wallets
          WHERE (platform_wallets.wallet_type = 'hot'::text)), (0)::numeric) AS total_hot,
    COALESCE(( SELECT sum(platform_wallets.balance) AS sum
           FROM public.platform_wallets
          WHERE (platform_wallets.wallet_type = 'cold'::text)), (0)::numeric) AS total_cold,
    COALESCE(( SELECT sum(platform_wallets.balance) AS sum
           FROM public.platform_wallets), (0)::numeric) AS total_platform_funds,
    COALESCE(( SELECT sum(casino_wallets.balance) AS sum
           FROM public.casino_wallets), (0)::numeric) AS total_user_balances,
    COALESCE(( SELECT sum(crypto_withdrawals.amount) AS sum
           FROM public.crypto_withdrawals
          WHERE (crypto_withdrawals.status = 'pending'::text)), (0)::numeric) AS pending_withdrawals,
    ((COALESCE(( SELECT sum(platform_wallets.balance) AS sum
           FROM public.platform_wallets), (0)::numeric) - COALESCE(( SELECT sum(casino_wallets.balance) AS sum
           FROM public.casino_wallets), (0)::numeric)) - COALESCE(( SELECT sum(crypto_withdrawals.amount) AS sum
           FROM public.crypto_withdrawals
          WHERE (crypto_withdrawals.status = 'pending'::text)), (0)::numeric)) AS available_profit;


--
-- Name: two_factor_credentials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.two_factor_credentials (
    user_id uuid NOT NULL,
    pin_hash text,
    method text,
    enabled boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: upi_deposits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.upi_deposits (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    user_upi_id text NOT NULL,
    amount_inr numeric NOT NULL,
    amount_usdt numeric,
    utr_reference text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    review_note text,
    reviewed_by uuid,
    reviewed_at timestamp with time zone,
    credited_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT upi_deposits_amount_inr_check CHECK ((amount_inr > (0)::numeric))
);


--
-- Name: user_deposit_addresses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_deposit_addresses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    chain text NOT NULL,
    address text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    derivation_index bigint
);


--
-- Name: user_rate_limits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_rate_limits (
    user_id uuid NOT NULL,
    bets_last_hour integer DEFAULT 0 NOT NULL,
    bets_hour_window_start timestamp with time zone DEFAULT now() NOT NULL,
    active_games integer DEFAULT 0 NOT NULL,
    withdrawals_today integer DEFAULT 0 NOT NULL,
    withdrawals_day_start date DEFAULT CURRENT_DATE NOT NULL,
    deposits_today integer DEFAULT 0 NOT NULL,
    deposits_day_start date DEFAULT CURRENT_DATE NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_roles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    role public.app_role NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    created_by uuid
);


--
-- Name: user_wallet_index_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_wallet_index_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: wallet_balance_snapshot_pre_v2; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wallet_balance_snapshot_pre_v2 (
    user_id uuid NOT NULL,
    balance numeric NOT NULL,
    locked_balance numeric DEFAULT 0 NOT NULL,
    total_wagered numeric DEFAULT 0 NOT NULL,
    total_won numeric DEFAULT 0 NOT NULL,
    total_deposited numeric DEFAULT 0 NOT NULL,
    total_withdrawn numeric DEFAULT 0 NOT NULL,
    ledger_sum numeric DEFAULT 0 NOT NULL,
    snapshotted_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: wallet_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wallet_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    amount numeric NOT NULL,
    type text NOT NULL,
    status text DEFAULT 'success'::text NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wallet_transactions_status_check CHECK ((status = ANY (ARRAY['success'::text, 'pending'::text, 'failed'::text]))),
    CONSTRAINT wallet_transactions_type_check CHECK ((type = ANY (ARRAY['deposit'::text, 'withdrawal'::text, 'bonus'::text])))
);


--
-- Name: wallet_withdrawals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wallet_withdrawals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    amount numeric NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    reviewed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    CONSTRAINT wallet_withdrawals_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);


--
-- Name: wallets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wallets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    balance numeric DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: wheel_spins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wheel_spins (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    prize_type text NOT NULL,
    prize_amount numeric DEFAULT 0 NOT NULL,
    spin_date date DEFAULT ((now() AT TIME ZONE 'UTC'::text))::date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ai_audit_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_audit_log ALTER COLUMN id SET DEFAULT nextval('public.ai_audit_log_id_seq'::regclass);


--
-- Name: convergence_diffs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.convergence_diffs ALTER COLUMN id SET DEFAULT nextval('public.convergence_diffs_id_seq'::regclass);


--
-- Name: crash_rounds round_number; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.crash_rounds ALTER COLUMN round_number SET DEFAULT nextval('public.crash_rounds_round_number_seq'::regclass);


--
-- Name: dual_path_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dual_path_log ALTER COLUMN id SET DEFAULT nextval('public.dual_path_log_id_seq'::regclass);


--
-- Name: reconcile_runs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconcile_runs ALTER COLUMN id SET DEFAULT nextval('public.reconcile_runs_id_seq'::regclass);


--
-- Name: telegram_dead_letter id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_dead_letter ALTER COLUMN id SET DEFAULT nextval('public.telegram_dead_letter_id_seq'::regclass);


--
-- Name: telegram_delivery_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_delivery_log ALTER COLUMN id SET DEFAULT nextval('public.telegram_delivery_log_id_seq'::regclass);


--
-- Name: admin_casino_config admin_casino_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_casino_config
    ADD CONSTRAINT admin_casino_config_pkey PRIMARY KEY (id);


--
-- Name: admin_financial_actions admin_financial_actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_financial_actions
    ADD CONSTRAINT admin_financial_actions_pkey PRIMARY KEY (id);


--
-- Name: admin_login_attempts admin_login_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_login_attempts
    ADD CONSTRAINT admin_login_attempts_pkey PRIMARY KEY (id);


--
-- Name: admin_pin_credentials admin_pin_credentials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_pin_credentials
    ADD CONSTRAINT admin_pin_credentials_pkey PRIMARY KEY (id);


--
-- Name: admin_pin_sessions admin_pin_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_pin_sessions
    ADD CONSTRAINT admin_pin_sessions_pkey PRIMARY KEY (token);


--
-- Name: ai_audit_log ai_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_audit_log
    ADD CONSTRAINT ai_audit_log_pkey PRIMARY KEY (id);


--
-- Name: anomaly_events anomaly_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.anomaly_events
    ADD CONSTRAINT anomaly_events_pkey PRIMARY KEY (id);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: bank_accounts bank_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_accounts
    ADD CONSTRAINT bank_accounts_pkey PRIMARY KEY (id);


--
-- Name: blog_posts blog_posts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blog_posts
    ADD CONSTRAINT blog_posts_pkey PRIMARY KEY (id);


--
-- Name: blog_posts blog_posts_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blog_posts
    ADD CONSTRAINT blog_posts_slug_key UNIQUE (slug);


--
-- Name: bonus_campaigns bonus_campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bonus_campaigns
    ADD CONSTRAINT bonus_campaigns_pkey PRIMARY KEY (id);


--
-- Name: bonus_claims bonus_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bonus_claims
    ADD CONSTRAINT bonus_claims_pkey PRIMARY KEY (id);


--
-- Name: bonus_claims bonus_claims_user_id_campaign_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bonus_claims
    ADD CONSTRAINT bonus_claims_user_id_campaign_id_key UNIQUE (user_id, campaign_id);


--
-- Name: c7_cards_games c7_cards_games_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.c7_cards_games
    ADD CONSTRAINT c7_cards_games_idempotency_key_key UNIQUE (idempotency_key);


--
-- Name: c7_cards_games c7_cards_games_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.c7_cards_games
    ADD CONSTRAINT c7_cards_games_pkey PRIMARY KEY (id);


--
-- Name: casino_bets casino_bets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_bets
    ADD CONSTRAINT casino_bets_pkey PRIMARY KEY (id);


--
-- Name: casino_bets casino_bets_session_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_bets
    ADD CONSTRAINT casino_bets_session_id_key UNIQUE (session_id);


--
-- Name: casino_settings casino_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_settings
    ADD CONSTRAINT casino_settings_pkey PRIMARY KEY (user_id);


--
-- Name: casino_transactions casino_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_transactions
    ADD CONSTRAINT casino_transactions_pkey PRIMARY KEY (id);


--
-- Name: casino_wallets casino_wallets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_wallets
    ADD CONSTRAINT casino_wallets_pkey PRIMARY KEY (id);


--
-- Name: casino_wallets casino_wallets_user_id_currency_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_wallets
    ADD CONSTRAINT casino_wallets_user_id_currency_key UNIQUE (user_id, currency);


--
-- Name: ccavenue_orders ccavenue_orders_order_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ccavenue_orders
    ADD CONSTRAINT ccavenue_orders_order_id_key UNIQUE (order_id);


--
-- Name: ccavenue_orders ccavenue_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ccavenue_orders
    ADD CONSTRAINT ccavenue_orders_pkey PRIMARY KEY (id);


--
-- Name: chat_messages chat_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_pkey PRIMARY KEY (id);


--
-- Name: containment_thresholds containment_thresholds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.containment_thresholds
    ADD CONSTRAINT containment_thresholds_pkey PRIMARY KEY (key);


--
-- Name: convergence_diffs convergence_diffs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.convergence_diffs
    ADD CONSTRAINT convergence_diffs_pkey PRIMARY KEY (id);


--
-- Name: crash_bets crash_bets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.crash_bets
    ADD CONSTRAINT crash_bets_pkey PRIMARY KEY (id);


--
-- Name: crash_rounds crash_rounds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.crash_rounds
    ADD CONSTRAINT crash_rounds_pkey PRIMARY KEY (id);


--
-- Name: crypto_deposits crypto_deposits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.crypto_deposits
    ADD CONSTRAINT crypto_deposits_pkey PRIMARY KEY (id);


--
-- Name: crypto_withdrawals crypto_withdrawals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.crypto_withdrawals
    ADD CONSTRAINT crypto_withdrawals_pkey PRIMARY KEY (id);


--
-- Name: daily_bonus_claims daily_bonus_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_bonus_claims
    ADD CONSTRAINT daily_bonus_claims_pkey PRIMARY KEY (id);


--
-- Name: daily_bonus_claims daily_bonus_claims_user_id_claim_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_bonus_claims
    ADD CONSTRAINT daily_bonus_claims_user_id_claim_date_key UNIQUE (user_id, claim_date);


--
-- Name: deposit_monitors deposit_monitors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deposit_monitors
    ADD CONSTRAINT deposit_monitors_pkey PRIMARY KEY (id);


--
-- Name: deposit_scan_state deposit_scan_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deposit_scan_state
    ADD CONSTRAINT deposit_scan_state_pkey PRIMARY KEY (chain);


--
-- Name: dual_path_log dual_path_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dual_path_log
    ADD CONSTRAINT dual_path_log_pkey PRIMARY KEY (id);


--
-- Name: email_otps email_otps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_otps
    ADD CONSTRAINT email_otps_pkey PRIMARY KEY (id);


--
-- Name: email_send_log email_send_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_send_log
    ADD CONSTRAINT email_send_log_pkey PRIMARY KEY (id);


--
-- Name: email_send_state email_send_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_send_state
    ADD CONSTRAINT email_send_state_pkey PRIMARY KEY (id);


--
-- Name: email_unsubscribe_tokens email_unsubscribe_tokens_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_unsubscribe_tokens
    ADD CONSTRAINT email_unsubscribe_tokens_email_key UNIQUE (email);


--
-- Name: email_unsubscribe_tokens email_unsubscribe_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_unsubscribe_tokens
    ADD CONSTRAINT email_unsubscribe_tokens_pkey PRIMARY KEY (id);


--
-- Name: email_unsubscribe_tokens email_unsubscribe_tokens_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_unsubscribe_tokens
    ADD CONSTRAINT email_unsubscribe_tokens_token_key UNIQUE (token);


--
-- Name: engine_circuit_breakers engine_circuit_breakers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.engine_circuit_breakers
    ADD CONSTRAINT engine_circuit_breakers_pkey PRIMARY KEY (scope);


--
-- Name: fair_seeds fair_seeds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fair_seeds
    ADD CONSTRAINT fair_seeds_pkey PRIMARY KEY (id);


--
-- Name: fiat_topups fiat_topups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fiat_topups
    ADD CONSTRAINT fiat_topups_pkey PRIMARY KEY (id);


--
-- Name: fiat_topups fiat_topups_stripe_session_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fiat_topups
    ADD CONSTRAINT fiat_topups_stripe_session_id_key UNIQUE (stripe_session_id);


--
-- Name: game_sessions game_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_sessions
    ADD CONSTRAINT game_sessions_pkey PRIMARY KEY (id);


--
-- Name: geo_settings geo_settings_country_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.geo_settings
    ADD CONSTRAINT geo_settings_country_code_key UNIQUE (country_code);


--
-- Name: geo_settings geo_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.geo_settings
    ADD CONSTRAINT geo_settings_pkey PRIMARY KEY (id);


--
-- Name: idempotency_keys idempotency_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_pkey PRIMARY KEY (id);


--
-- Name: idempotency_keys idempotency_keys_user_id_endpoint_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_user_id_endpoint_key_key UNIQUE (user_id, endpoint, key);


--
-- Name: ip_blocklist ip_blocklist_ip_address_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ip_blocklist
    ADD CONSTRAINT ip_blocklist_ip_address_key UNIQUE (ip_address);


--
-- Name: ip_blocklist ip_blocklist_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ip_blocklist
    ADD CONSTRAINT ip_blocklist_pkey PRIMARY KEY (id);


--
-- Name: jackpot_wins jackpot_wins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jackpot_wins
    ADD CONSTRAINT jackpot_wins_pkey PRIMARY KEY (id);


--
-- Name: jackpots jackpots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jackpots
    ADD CONSTRAINT jackpots_pkey PRIMARY KEY (id);


--
-- Name: jvc_investments jvc_investments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jvc_investments
    ADD CONSTRAINT jvc_investments_pkey PRIMARY KEY (id);


--
-- Name: jvc_investments jvc_investments_user_id_pool_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jvc_investments
    ADD CONSTRAINT jvc_investments_user_id_pool_id_key UNIQUE (user_id, pool_id);


--
-- Name: jvc_pools jvc_pools_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jvc_pools
    ADD CONSTRAINT jvc_pools_pkey PRIMARY KEY (id);


--
-- Name: kyc_submissions kyc_submissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kyc_submissions
    ADD CONSTRAINT kyc_submissions_pkey PRIMARY KEY (id);


--
-- Name: kyc_submissions kyc_submissions_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kyc_submissions
    ADD CONSTRAINT kyc_submissions_user_id_key UNIQUE (user_id);


--
-- Name: ledger_attestations ledger_attestations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ledger_attestations
    ADD CONSTRAINT ledger_attestations_pkey PRIMARY KEY (attestation_date);


--
-- Name: ledger_chain_heads ledger_chain_heads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ledger_chain_heads
    ADD CONSTRAINT ledger_chain_heads_pkey PRIMARY KEY (user_id);


--
-- Name: mines_games mines_games_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mines_games
    ADD CONSTRAINT mines_games_idempotency_key_key UNIQUE (idempotency_key);


--
-- Name: mines_games mines_games_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mines_games
    ADD CONSTRAINT mines_games_pkey PRIMARY KEY (id);


--
-- Name: notification_reads notification_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_reads
    ADD CONSTRAINT notification_reads_pkey PRIMARY KEY (user_id, notification_id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: owner_withdrawals owner_withdrawals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owner_withdrawals
    ADD CONSTRAINT owner_withdrawals_pkey PRIMARY KEY (id);


--
-- Name: payment_gateway_keys payment_gateway_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_gateway_keys
    ADD CONSTRAINT payment_gateway_keys_pkey PRIMARY KEY (key);


--
-- Name: payout_holds payout_holds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payout_holds
    ADD CONSTRAINT payout_holds_pkey PRIMARY KEY (id);


--
-- Name: payout_requests payout_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payout_requests
    ADD CONSTRAINT payout_requests_pkey PRIMARY KEY (id);


--
-- Name: paypal_payment_intents paypal_payment_intents_paypal_order_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paypal_payment_intents
    ADD CONSTRAINT paypal_payment_intents_paypal_order_id_key UNIQUE (paypal_order_id);


--
-- Name: paypal_payment_intents paypal_payment_intents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paypal_payment_intents
    ADD CONSTRAINT paypal_payment_intents_pkey PRIMARY KEY (id);


--
-- Name: paypal_unmatched_payments paypal_unmatched_payments_paypal_capture_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paypal_unmatched_payments
    ADD CONSTRAINT paypal_unmatched_payments_paypal_capture_id_key UNIQUE (paypal_capture_id);


--
-- Name: paypal_unmatched_payments paypal_unmatched_payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paypal_unmatched_payments
    ADD CONSTRAINT paypal_unmatched_payments_pkey PRIMARY KEY (id);


--
-- Name: phone_auth_secrets phone_auth_secrets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phone_auth_secrets
    ADD CONSTRAINT phone_auth_secrets_pkey PRIMARY KEY (user_id);


--
-- Name: phone_otp_codes phone_otp_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phone_otp_codes
    ADD CONSTRAINT phone_otp_codes_pkey PRIMARY KEY (id);


--
-- Name: platform_fees platform_fees_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_fees
    ADD CONSTRAINT platform_fees_pkey PRIMARY KEY (id);


--
-- Name: platform_revenue platform_revenue_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_revenue
    ADD CONSTRAINT platform_revenue_date_key UNIQUE (date);


--
-- Name: platform_revenue_entries platform_revenue_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_revenue_entries
    ADD CONSTRAINT platform_revenue_entries_pkey PRIMARY KEY (id);


--
-- Name: platform_revenue platform_revenue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_revenue
    ADD CONSTRAINT platform_revenue_pkey PRIMARY KEY (id);


--
-- Name: platform_wallet_keys platform_wallet_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_wallet_keys
    ADD CONSTRAINT platform_wallet_keys_pkey PRIMARY KEY (id);


--
-- Name: platform_wallets platform_wallets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_wallets
    ADD CONSTRAINT platform_wallets_pkey PRIMARY KEY (id);


--
-- Name: platform_wallets platform_wallets_wallet_type_chain_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_wallets
    ADD CONSTRAINT platform_wallets_wallet_type_chain_key UNIQUE (wallet_type, chain);


--
-- Name: portfolios portfolios_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolios
    ADD CONSTRAINT portfolios_pkey PRIMARY KEY (id);


--
-- Name: portfolios portfolios_user_id_token_symbol_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolios
    ADD CONSTRAINT portfolios_user_id_token_symbol_key UNIQUE (user_id, token_symbol);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);


--
-- Name: profiles profiles_referral_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_referral_code_key UNIQUE (referral_code);


--
-- Name: rate_limits rate_limits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rate_limits
    ADD CONSTRAINT rate_limits_pkey PRIMARY KEY (id);


--
-- Name: rate_limits rate_limits_user_id_action_type_window_start_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rate_limits
    ADD CONSTRAINT rate_limits_user_id_action_type_window_start_key UNIQUE (user_id, action_type, window_start);


--
-- Name: razorpay_orders razorpay_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.razorpay_orders
    ADD CONSTRAINT razorpay_orders_pkey PRIMARY KEY (id);


--
-- Name: razorpay_orders razorpay_orders_razorpay_order_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.razorpay_orders
    ADD CONSTRAINT razorpay_orders_razorpay_order_id_key UNIQUE (razorpay_order_id);


--
-- Name: razorpay_orders razorpay_orders_razorpay_payment_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.razorpay_orders
    ADD CONSTRAINT razorpay_orders_razorpay_payment_id_key UNIQUE (razorpay_payment_id);


--
-- Name: reconcile_runs reconcile_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconcile_runs
    ADD CONSTRAINT reconcile_runs_pkey PRIMARY KEY (id);


--
-- Name: referral_rewards referral_rewards_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_rewards
    ADD CONSTRAINT referral_rewards_pkey PRIMARY KEY (id);


--
-- Name: referral_rewards referral_rewards_referred_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referral_rewards
    ADD CONSTRAINT referral_rewards_referred_user_id_key UNIQUE (referred_user_id);


--
-- Name: referrals referrals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referrals
    ADD CONSTRAINT referrals_pkey PRIMARY KEY (id);


--
-- Name: referrals referrals_referee_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referrals
    ADD CONSTRAINT referrals_referee_id_key UNIQUE (referee_id);


--
-- Name: service_inquiries service_inquiries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_inquiries
    ADD CONSTRAINT service_inquiries_pkey PRIMARY KEY (id);


--
-- Name: sports_bets sports_bets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sports_bets
    ADD CONSTRAINT sports_bets_pkey PRIMARY KEY (id);


--
-- Name: sports_fixtures sports_fixtures_external_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sports_fixtures
    ADD CONSTRAINT sports_fixtures_external_id_key UNIQUE (external_id);


--
-- Name: sports_fixtures sports_fixtures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sports_fixtures
    ADD CONSTRAINT sports_fixtures_pkey PRIMARY KEY (id);


--
-- Name: stakes stakes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stakes
    ADD CONSTRAINT stakes_pkey PRIMARY KEY (id);


--
-- Name: suppressed_emails suppressed_emails_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppressed_emails
    ADD CONSTRAINT suppressed_emails_email_key UNIQUE (email);


--
-- Name: suppressed_emails suppressed_emails_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppressed_emails
    ADD CONSTRAINT suppressed_emails_pkey PRIMARY KEY (id);


--
-- Name: sweep_attempts sweep_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sweep_attempts
    ADD CONSTRAINT sweep_attempts_pkey PRIMARY KEY (id);


--
-- Name: sweep_runs sweep_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sweep_runs
    ADD CONSTRAINT sweep_runs_pkey PRIMARY KEY (id);


--
-- Name: system_config system_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_config
    ADD CONSTRAINT system_config_pkey PRIMARY KEY (key);


--
-- Name: telegram_channel_broadcasts telegram_channel_broadcasts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_channel_broadcasts
    ADD CONSTRAINT telegram_channel_broadcasts_pkey PRIMARY KEY (id);


--
-- Name: telegram_channels telegram_channels_channel_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_channels
    ADD CONSTRAINT telegram_channels_channel_username_key UNIQUE (channel_username);


--
-- Name: telegram_channels telegram_channels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_channels
    ADD CONSTRAINT telegram_channels_pkey PRIMARY KEY (id);


--
-- Name: telegram_dead_letter telegram_dead_letter_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_dead_letter
    ADD CONSTRAINT telegram_dead_letter_pkey PRIMARY KEY (id);


--
-- Name: telegram_delivery_log telegram_delivery_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_delivery_log
    ADD CONSTRAINT telegram_delivery_log_pkey PRIMARY KEY (id);


--
-- Name: telegram_link_tokens telegram_link_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_link_tokens
    ADD CONSTRAINT telegram_link_tokens_pkey PRIMARY KEY (token);


--
-- Name: trading_positions trading_positions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trading_positions
    ADD CONSTRAINT trading_positions_pkey PRIMARY KEY (id);


--
-- Name: transactions transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_pkey PRIMARY KEY (id);


--
-- Name: two_factor_credentials two_factor_credentials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.two_factor_credentials
    ADD CONSTRAINT two_factor_credentials_pkey PRIMARY KEY (user_id);


--
-- Name: upi_deposits upi_deposits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upi_deposits
    ADD CONSTRAINT upi_deposits_pkey PRIMARY KEY (id);


--
-- Name: user_deposit_addresses user_deposit_addresses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_deposit_addresses
    ADD CONSTRAINT user_deposit_addresses_pkey PRIMARY KEY (id);


--
-- Name: user_deposit_addresses user_deposit_addresses_user_id_chain_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_deposit_addresses
    ADD CONSTRAINT user_deposit_addresses_user_id_chain_key UNIQUE (user_id, chain);


--
-- Name: user_rate_limits user_rate_limits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_rate_limits
    ADD CONSTRAINT user_rate_limits_pkey PRIMARY KEY (user_id);


--
-- Name: user_roles user_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_pkey PRIMARY KEY (id);


--
-- Name: user_roles user_roles_user_id_role_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_role_key UNIQUE (user_id, role);


--
-- Name: wallet_balance_snapshot_daily wallet_balance_snapshot_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_balance_snapshot_daily
    ADD CONSTRAINT wallet_balance_snapshot_daily_pkey PRIMARY KEY (snapshot_date, user_id);


--
-- Name: wallet_balance_snapshot_pre_v2 wallet_balance_snapshot_pre_v2_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_balance_snapshot_pre_v2
    ADD CONSTRAINT wallet_balance_snapshot_pre_v2_pkey PRIMARY KEY (user_id);


--
-- Name: wallet_transactions wallet_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_transactions
    ADD CONSTRAINT wallet_transactions_pkey PRIMARY KEY (id);


--
-- Name: wallet_withdrawals wallet_withdrawals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_withdrawals
    ADD CONSTRAINT wallet_withdrawals_pkey PRIMARY KEY (id);


--
-- Name: wallets wallets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallets
    ADD CONSTRAINT wallets_pkey PRIMARY KEY (id);


--
-- Name: wallets wallets_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallets
    ADD CONSTRAINT wallets_user_id_key UNIQUE (user_id);


--
-- Name: wheel_spins wheel_spins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wheel_spins
    ADD CONSTRAINT wheel_spins_pkey PRIMARY KEY (id);


--
-- Name: casino_bets_tx_code_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX casino_bets_tx_code_uniq ON public.casino_bets USING btree (tx_code);


--
-- Name: casino_transactions_idempotency_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX casino_transactions_idempotency_idx ON public.casino_transactions USING btree (user_id, type, reference_id) WHERE (reference_id IS NOT NULL);


--
-- Name: casino_transactions_reference_type_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX casino_transactions_reference_type_uniq ON public.casino_transactions USING btree (reference_id, type) WHERE (reference_id IS NOT NULL);


--
-- Name: casino_transactions_tx_code_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX casino_transactions_tx_code_uniq ON public.casino_transactions USING btree (tx_code);


--
-- Name: crypto_deposits_tx_code_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX crypto_deposits_tx_code_uniq ON public.crypto_deposits USING btree (tx_code);


--
-- Name: crypto_withdrawals_tx_code_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX crypto_withdrawals_tx_code_uniq ON public.crypto_withdrawals USING btree (tx_code);


--
-- Name: idx_admin_login_attempts_user_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_login_attempts_user_recent ON public.admin_login_attempts USING btree (user_id, attempted_at DESC);


--
-- Name: idx_afa_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_afa_admin ON public.admin_financial_actions USING btree (admin_id, created_at DESC);


--
-- Name: idx_afa_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_afa_target ON public.admin_financial_actions USING btree (target_user_id, created_at DESC);


--
-- Name: idx_ai_audit_log_caller_fn; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_audit_log_caller_fn ON public.ai_audit_log USING btree (caller_fn, created_at DESC);


--
-- Name: idx_ai_audit_log_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_audit_log_created_at ON public.ai_audit_log USING btree (created_at DESC);


--
-- Name: idx_ai_audit_log_provider; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_audit_log_provider ON public.ai_audit_log USING btree (provider, created_at DESC);


--
-- Name: idx_anomaly_events_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_anomaly_events_recent ON public.anomaly_events USING btree (created_at DESC);


--
-- Name: idx_anomaly_events_rule; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_anomaly_events_rule ON public.anomaly_events USING btree (rule, created_at DESC);


--
-- Name: idx_audit_logs_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_logs_created_at ON public.audit_logs USING btree (created_at DESC);


--
-- Name: idx_audit_logs_event_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_logs_event_type ON public.audit_logs USING btree (event_type);


--
-- Name: idx_audit_logs_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_logs_user_id ON public.audit_logs USING btree (user_id);


--
-- Name: idx_blog_posts_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_blog_posts_category ON public.blog_posts USING btree (category, status);


--
-- Name: idx_blog_posts_published; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_blog_posts_published ON public.blog_posts USING btree (published_at DESC) WHERE (status = 'published'::text);


--
-- Name: idx_blog_posts_slug; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_blog_posts_slug ON public.blog_posts USING btree (slug);


--
-- Name: idx_c7_cards_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_c7_cards_created ON public.c7_cards_games USING btree (created_at DESC);


--
-- Name: idx_c7_cards_user_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_c7_cards_user_status ON public.c7_cards_games USING btree (user_id, status);


--
-- Name: idx_casino_bets_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_casino_bets_session ON public.casino_bets USING btree (session_id);


--
-- Name: idx_casino_bets_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_casino_bets_user ON public.casino_bets USING btree (user_id);


--
-- Name: idx_casino_transactions_engine_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_casino_transactions_engine_created ON public.casino_transactions USING btree (engine, created_at DESC);


--
-- Name: idx_casino_tx_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_casino_tx_type ON public.casino_transactions USING btree (type);


--
-- Name: idx_casino_tx_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_casino_tx_user ON public.casino_transactions USING btree (user_id);


--
-- Name: idx_casino_tx_user_chain_seq; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_casino_tx_user_chain_seq ON public.casino_transactions USING btree (user_id, chain_seq);


--
-- Name: idx_casino_wallets_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_casino_wallets_user ON public.casino_wallets USING btree (user_id);


--
-- Name: idx_ccavenue_orders_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ccavenue_orders_user ON public.ccavenue_orders USING btree (user_id, created_at DESC);


--
-- Name: idx_cd_rule_unresolved; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cd_rule_unresolved ON public.convergence_diffs USING btree (rule_name, detected_at DESC) WHERE (resolved_at IS NULL);


--
-- Name: idx_cd_severity_unresolved; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cd_severity_unresolved ON public.convergence_diffs USING btree (severity, detected_at DESC) WHERE (resolved_at IS NULL);


--
-- Name: idx_cd_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cd_user ON public.convergence_diffs USING btree (user_id) WHERE (user_id IS NOT NULL);


--
-- Name: idx_chat_messages_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_chat_messages_created_at ON public.chat_messages USING btree (created_at DESC);


--
-- Name: idx_convergence_diffs_ack; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_convergence_diffs_ack ON public.convergence_diffs USING btree (acknowledged, detected_at DESC);


--
-- Name: idx_crash_bets_round; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_crash_bets_round ON public.crash_bets USING btree (round_id);


--
-- Name: idx_crash_bets_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_crash_bets_user ON public.crash_bets USING btree (user_id);


--
-- Name: idx_ct_idempotency; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_ct_idempotency ON public.casino_transactions USING btree (idempotency_key) WHERE (idempotency_key IS NOT NULL);


--
-- Name: idx_ct_user_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ct_user_created ON public.casino_transactions USING btree (user_id, created_at DESC);


--
-- Name: idx_cw_idempotency; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_cw_idempotency ON public.crypto_withdrawals USING btree (idempotency_key) WHERE (idempotency_key IS NOT NULL);


--
-- Name: idx_dpl_engine_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dpl_engine_status ON public.dual_path_log USING btree (engine, status, created_at DESC);


--
-- Name: idx_dpl_route_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dpl_route_created ON public.dual_path_log USING btree (route, created_at DESC);


--
-- Name: idx_dpl_user_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dpl_user_created ON public.dual_path_log USING btree (user_id, created_at DESC);


--
-- Name: idx_email_otps_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_otps_email ON public.email_otps USING btree (lower(email), created_at DESC);


--
-- Name: idx_email_otps_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_otps_expires ON public.email_otps USING btree (expires_at);


--
-- Name: idx_email_send_log_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_send_log_created ON public.email_send_log USING btree (created_at DESC);


--
-- Name: idx_email_send_log_message; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_send_log_message ON public.email_send_log USING btree (message_id);


--
-- Name: idx_email_send_log_message_sent_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_email_send_log_message_sent_unique ON public.email_send_log USING btree (message_id) WHERE (status = 'sent'::text);


--
-- Name: idx_email_send_log_recipient; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_send_log_recipient ON public.email_send_log USING btree (recipient_email);


--
-- Name: idx_fair_seeds_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_fair_seeds_user ON public.fair_seeds USING btree (user_id, is_active);


--
-- Name: idx_fiat_topups_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_fiat_topups_session ON public.fiat_topups USING btree (stripe_session_id);


--
-- Name: idx_fiat_topups_user_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_fiat_topups_user_created ON public.fiat_topups USING btree (user_id, created_at DESC);


--
-- Name: idx_game_sessions_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_game_sessions_status ON public.game_sessions USING btree (status);


--
-- Name: idx_game_sessions_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_game_sessions_type ON public.game_sessions USING btree (game_type);


--
-- Name: idx_game_sessions_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_game_sessions_user ON public.game_sessions USING btree (user_id);


--
-- Name: idx_idempotency_keys_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_idempotency_keys_created_at ON public.idempotency_keys USING btree (created_at);


--
-- Name: idx_mines_user_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mines_user_active ON public.mines_games USING btree (user_id) WHERE (status = 'active'::text);


--
-- Name: idx_payout_holds_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payout_holds_pending ON public.payout_holds USING btree (created_at) WHERE (status = 'pending'::text);


--
-- Name: idx_payout_holds_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payout_holds_user ON public.payout_holds USING btree (user_id, created_at DESC);


--
-- Name: idx_payout_requests_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payout_requests_status_created ON public.payout_requests USING btree (status, created_at DESC);


--
-- Name: idx_payout_requests_user_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payout_requests_user_created ON public.payout_requests USING btree (user_id, created_at DESC);


--
-- Name: idx_paypal_intents_user_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_paypal_intents_user_status_created ON public.paypal_payment_intents USING btree (user_id, status, created_at DESC);


--
-- Name: idx_paypal_unmatched_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_paypal_unmatched_status_created ON public.paypal_unmatched_payments USING btree (status, created_at DESC);


--
-- Name: idx_phone_otp_codes_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_phone_otp_codes_phone ON public.phone_otp_codes USING btree (phone, created_at DESC);


--
-- Name: idx_pre_fee_type_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pre_fee_type_created ON public.platform_revenue_entries USING btree (fee_type, created_at DESC);


--
-- Name: idx_pre_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pre_user ON public.platform_revenue_entries USING btree (user_id);


--
-- Name: idx_profiles_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_profiles_phone ON public.profiles USING btree (phone);


--
-- Name: idx_razorpay_orders_payment; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_razorpay_orders_payment ON public.razorpay_orders USING btree (razorpay_payment_id);


--
-- Name: idx_razorpay_orders_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_razorpay_orders_user ON public.razorpay_orders USING btree (user_id, created_at DESC);


--
-- Name: idx_reconcile_runs_started; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reconcile_runs_started ON public.reconcile_runs USING btree (started_at DESC);


--
-- Name: idx_refrew_referrer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_refrew_referrer ON public.referral_rewards USING btree (referrer_user_id);


--
-- Name: idx_refrew_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_refrew_status ON public.referral_rewards USING btree (status);


--
-- Name: idx_sports_bets_fixture; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sports_bets_fixture ON public.sports_bets USING btree (fixture_id, status);


--
-- Name: idx_sports_bets_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sports_bets_user ON public.sports_bets USING btree (user_id, created_at DESC);


--
-- Name: idx_sports_fixtures_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sports_fixtures_start ON public.sports_fixtures USING btree (start_time);


--
-- Name: idx_sports_fixtures_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sports_fixtures_status ON public.sports_fixtures USING btree (status, start_time);


--
-- Name: idx_suppressed_emails_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_suppressed_emails_email ON public.suppressed_emails USING btree (email);


--
-- Name: idx_sweep_attempts_run; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sweep_attempts_run ON public.sweep_attempts USING btree (run_id);


--
-- Name: idx_sweep_attempts_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sweep_attempts_user ON public.sweep_attempts USING btree (user_id);


--
-- Name: idx_sweep_runs_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sweep_runs_created ON public.sweep_runs USING btree (created_at DESC);


--
-- Name: idx_tcb_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tcb_pending ON public.telegram_channel_broadcasts USING btree (status, scheduled_at) WHERE (status = 'pending'::text);


--
-- Name: idx_tg_delivery_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tg_delivery_created ON public.telegram_delivery_log USING btree (created_at DESC);


--
-- Name: idx_tg_delivery_failed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tg_delivery_failed ON public.telegram_delivery_log USING btree (created_at DESC) WHERE (ok = false);


--
-- Name: idx_tg_dl_unreplayed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tg_dl_unreplayed ON public.telegram_dead_letter USING btree (created_at DESC) WHERE (replayed_at IS NULL);


--
-- Name: idx_trading_positions_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_trading_positions_open ON public.trading_positions USING btree (status, symbol) WHERE (status = 'open'::text);


--
-- Name: idx_uda_address; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_uda_address ON public.user_deposit_addresses USING btree (address);


--
-- Name: idx_uda_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_uda_user ON public.user_deposit_addresses USING btree (user_id);


--
-- Name: idx_unsubscribe_tokens_token; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_unsubscribe_tokens_token ON public.email_unsubscribe_tokens USING btree (token);


--
-- Name: idx_upi_deposits_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_upi_deposits_status ON public.upi_deposits USING btree (status, created_at DESC);


--
-- Name: idx_upi_deposits_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_upi_deposits_user ON public.upi_deposits USING btree (user_id, created_at DESC);


--
-- Name: idx_wbsd_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_wbsd_user ON public.wallet_balance_snapshot_daily USING btree (user_id, snapshot_date DESC);


--
-- Name: notifications_broadcast_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_broadcast_created_idx ON public.notifications USING btree (created_at DESC) WHERE (user_id IS NULL);


--
-- Name: notifications_user_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_user_created_idx ON public.notifications USING btree (user_id, created_at DESC);


--
-- Name: platform_wallet_keys_chain_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX platform_wallet_keys_chain_uniq ON public.platform_wallet_keys USING btree (chain);


--
-- Name: uniq_casino_tx_user_idem; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_casino_tx_user_idem ON public.casino_transactions USING btree (user_id, idempotency_key) WHERE (idempotency_key IS NOT NULL);


--
-- Name: uq_crypto_deposits_tx_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_crypto_deposits_tx_hash ON public.crypto_deposits USING btree (tx_hash) WHERE (tx_hash IS NOT NULL);


--
-- Name: uq_crypto_withdrawals_tx_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_crypto_withdrawals_tx_hash ON public.crypto_withdrawals USING btree (tx_hash) WHERE (tx_hash IS NOT NULL);


--
-- Name: uq_deposit_monitors_tx_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_deposit_monitors_tx_hash ON public.deposit_monitors USING btree (tx_hash) WHERE (tx_hash IS NOT NULL);


--
-- Name: uq_tcb_dedup; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_tcb_dedup ON public.telegram_channel_broadcasts USING btree (channel_id, kind, source_ref) WHERE (source_ref IS NOT NULL);


--
-- Name: uq_upi_deposits_utr; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_upi_deposits_utr ON public.upi_deposits USING btree (utr_reference);


--
-- Name: user_deposit_addresses_chain_address_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_deposit_addresses_chain_address_uniq ON public.user_deposit_addresses USING btree (chain, address);


--
-- Name: user_deposit_addresses_user_chain_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_deposit_addresses_user_chain_uniq ON public.user_deposit_addresses USING btree (user_id, chain);


--
-- Name: wheel_spins_user_day_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX wheel_spins_user_day_uniq ON public.wheel_spins USING btree (user_id, spin_date);


--
-- Name: casino_bets audit_casino_bets; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_casino_bets AFTER INSERT ON public.casino_bets FOR EACH ROW EXECUTE FUNCTION public.tg_audit_casino_bets();


--
-- Name: casino_wallets audit_casino_wallets; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_casino_wallets AFTER UPDATE OF balance ON public.casino_wallets FOR EACH ROW EXECUTE FUNCTION public.tg_audit_casino_wallets();


--
-- Name: crypto_deposits audit_crypto_deposits; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_crypto_deposits AFTER INSERT OR UPDATE ON public.crypto_deposits FOR EACH ROW EXECUTE FUNCTION public.tg_audit_crypto_deposits();


--
-- Name: crypto_withdrawals audit_crypto_withdrawals; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_crypto_withdrawals AFTER INSERT OR UPDATE ON public.crypto_withdrawals FOR EACH ROW EXECUTE FUNCTION public.tg_audit_crypto_withdrawals();


--
-- Name: profiles audit_profiles; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_profiles AFTER UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.tg_audit_profiles();


--
-- Name: casino_transactions casino_transactions_no_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER casino_transactions_no_delete BEFORE DELETE ON public.casino_transactions FOR EACH ROW EXECUTE FUNCTION public.tg_block_ledger_mutation();


--
-- Name: casino_transactions casino_transactions_no_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER casino_transactions_no_update BEFORE UPDATE ON public.casino_transactions FOR EACH ROW EXECUTE FUNCTION public.tg_block_ledger_mutation();


--
-- Name: casino_wallets casino_wallets_ledger_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER casino_wallets_ledger_only BEFORE UPDATE ON public.casino_wallets FOR EACH ROW EXECUTE FUNCTION public.casino_wallets_ledger_only();


--
-- Name: casino_wallets casino_wallets_no_seed_balance; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER casino_wallets_no_seed_balance BEFORE INSERT ON public.casino_wallets FOR EACH ROW EXECUTE FUNCTION public.casino_wallets_no_seed_balance();


--
-- Name: casino_wallets casino_wallets_updated; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER casino_wallets_updated BEFORE UPDATE ON public.casino_wallets FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: casino_wallets check_casino_wallet_balance; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER check_casino_wallet_balance BEFORE INSERT OR UPDATE ON public.casino_wallets FOR EACH ROW EXECUTE FUNCTION public.validate_casino_wallet_balance();


--
-- Name: game_sessions check_game_session; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER check_game_session BEFORE INSERT OR UPDATE ON public.game_sessions FOR EACH ROW EXECUTE FUNCTION public.validate_game_session();


--
-- Name: fair_seeds enforce_fair_seed_columns; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER enforce_fair_seed_columns BEFORE UPDATE ON public.fair_seeds FOR EACH ROW EXECUTE FUNCTION public.enforce_fair_seed_update();


--
-- Name: fiat_topups fiat_topups_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER fiat_topups_updated_at BEFORE UPDATE ON public.fiat_topups FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: user_roles guard_last_admin; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER guard_last_admin BEFORE DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.prevent_last_admin_deletion();


--
-- Name: profiles on_profile_welcome_notification; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER on_profile_welcome_notification AFTER INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.tg_welcome_notification();


--
-- Name: profiles profiles_block_sensitive_self_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER profiles_block_sensitive_self_update BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.tg_profiles_block_sensitive_self_update();


--
-- Name: casino_transactions tg_ledger_chain_compute; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER tg_ledger_chain_compute BEFORE INSERT ON public.casino_transactions FOR EACH ROW EXECUTE FUNCTION public.tg_ledger_chain_compute();


--
-- Name: chat_messages trg_chat_rate_limit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_chat_rate_limit BEFORE INSERT ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION public.check_chat_rate_limit();


--
-- Name: payout_requests trg_payout_requests_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_payout_requests_updated_at BEFORE UPDATE ON public.payout_requests FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: paypal_payment_intents trg_paypal_intents_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_paypal_intents_updated_at BEFORE UPDATE ON public.paypal_payment_intents FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: paypal_unmatched_payments trg_paypal_unmatched_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_paypal_unmatched_updated_at BEFORE UPDATE ON public.paypal_unmatched_payments FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: razorpay_orders trg_razorpay_orders_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_razorpay_orders_updated_at BEFORE UPDATE ON public.razorpay_orders FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: game_sessions trg_sync_casino_bet_on_session; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_sync_casino_bet_on_session AFTER INSERT OR UPDATE OF status, payout, profit, multiplier ON public.game_sessions FOR EACH ROW EXECUTE FUNCTION public.sync_casino_bet_from_session();


--
-- Name: telegram_channels trg_telegram_channels_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_telegram_channels_touch BEFORE UPDATE ON public.telegram_channels FOR EACH ROW EXECUTE FUNCTION public.tg_telegram_channels_touch();


--
-- Name: trading_positions trg_trading_positions_block_settlement; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_trading_positions_block_settlement BEFORE UPDATE ON public.trading_positions FOR EACH ROW EXECUTE FUNCTION public.tg_trading_positions_block_settlement_updates();


--
-- Name: trading_positions trg_trading_positions_block_settlement_updates; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_trading_positions_block_settlement_updates BEFORE UPDATE ON public.trading_positions FOR EACH ROW EXECUTE FUNCTION public.tg_trading_positions_block_settlement_updates();


--
-- Name: bank_accounts update_bank_accounts_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_bank_accounts_updated_at BEFORE UPDATE ON public.bank_accounts FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();


--
-- Name: blog_posts update_blog_posts_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_blog_posts_updated_at BEFORE UPDATE ON public.blog_posts FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: casino_settings update_casino_settings_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_casino_settings_updated_at BEFORE UPDATE ON public.casino_settings FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: portfolios update_portfolios_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_portfolios_updated_at BEFORE UPDATE ON public.portfolios FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();


--
-- Name: profiles update_profiles_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();


--
-- Name: service_inquiries update_service_inquiries_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_service_inquiries_updated_at BEFORE UPDATE ON public.service_inquiries FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: trading_positions update_trading_positions_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_trading_positions_updated_at BEFORE UPDATE ON public.trading_positions FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: two_factor_credentials update_two_factor_credentials_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_two_factor_credentials_updated_at BEFORE UPDATE ON public.two_factor_credentials FOR EACH ROW EXECUTE FUNCTION public.handle_two_factor_updated_at();


--
-- Name: upi_deposits update_upi_deposits_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_upi_deposits_updated_at BEFORE UPDATE ON public.upi_deposits FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: chat_messages validate_chat_username; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER validate_chat_username BEFORE INSERT ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION public.tg_validate_chat_username();


--
-- Name: audit_logs audit_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: bonus_claims bonus_claims_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bonus_claims
    ADD CONSTRAINT bonus_claims_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.bonus_campaigns(id) ON DELETE CASCADE;


--
-- Name: c7_cards_games c7_cards_games_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.c7_cards_games
    ADD CONSTRAINT c7_cards_games_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: casino_bets casino_bets_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casino_bets
    ADD CONSTRAINT casino_bets_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.game_sessions(id);


--
-- Name: crash_bets crash_bets_round_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.crash_bets
    ADD CONSTRAINT crash_bets_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.crash_rounds(id);


--
-- Name: daily_bonus_claims daily_bonus_claims_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_bonus_claims
    ADD CONSTRAINT daily_bonus_claims_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: jvc_investments jvc_investments_pool_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jvc_investments
    ADD CONSTRAINT jvc_investments_pool_id_fkey FOREIGN KEY (pool_id) REFERENCES public.jvc_pools(id) ON DELETE CASCADE;


--
-- Name: jvc_investments jvc_investments_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jvc_investments
    ADD CONSTRAINT jvc_investments_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: notification_reads notification_reads_notification_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_reads
    ADD CONSTRAINT notification_reads_notification_id_fkey FOREIGN KEY (notification_id) REFERENCES public.notifications(id) ON DELETE CASCADE;


--
-- Name: portfolios portfolios_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolios
    ADD CONSTRAINT portfolios_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: profiles profiles_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: profiles profiles_referred_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_referred_by_fkey FOREIGN KEY (referred_by) REFERENCES public.profiles(id);


--
-- Name: razorpay_orders razorpay_orders_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.razorpay_orders
    ADD CONSTRAINT razorpay_orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: referrals referrals_referee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referrals
    ADD CONSTRAINT referrals_referee_id_fkey FOREIGN KEY (referee_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: referrals referrals_referrer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.referrals
    ADD CONSTRAINT referrals_referrer_id_fkey FOREIGN KEY (referrer_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: sports_bets sports_bets_fixture_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sports_bets
    ADD CONSTRAINT sports_bets_fixture_id_fkey FOREIGN KEY (fixture_id) REFERENCES public.sports_fixtures(id) ON DELETE CASCADE;


--
-- Name: stakes stakes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stakes
    ADD CONSTRAINT stakes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: sweep_attempts sweep_attempts_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sweep_attempts
    ADD CONSTRAINT sweep_attempts_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.sweep_runs(id) ON DELETE CASCADE;


--
-- Name: telegram_channel_broadcasts telegram_channel_broadcasts_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_channel_broadcasts
    ADD CONSTRAINT telegram_channel_broadcasts_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.telegram_channels(id) ON DELETE CASCADE;


--
-- Name: transactions transactions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: two_factor_credentials two_factor_credentials_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.two_factor_credentials
    ADD CONSTRAINT two_factor_credentials_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: user_roles user_roles_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);


--
-- Name: user_roles user_roles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: wallet_transactions wallet_transactions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_transactions
    ADD CONSTRAINT wallet_transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: wallet_withdrawals wallet_withdrawals_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_withdrawals
    ADD CONSTRAINT wallet_withdrawals_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);


--
-- Name: wallet_withdrawals wallet_withdrawals_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_withdrawals
    ADD CONSTRAINT wallet_withdrawals_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: wallets wallets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallets
    ADD CONSTRAINT wallets_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: jackpots Admins can delete jackpots; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can delete jackpots" ON public.jackpots FOR DELETE USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: jvc_pools Admins can delete pools; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can delete pools" ON public.jvc_pools FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: user_roles Admins can delete roles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can delete roles" ON public.user_roles FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: service_inquiries Admins can delete service inquiries; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can delete service inquiries" ON public.service_inquiries FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: admin_casino_config Admins can insert casino config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can insert casino config" ON public.admin_casino_config FOR INSERT WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: jackpots Admins can insert jackpots; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can insert jackpots" ON public.jackpots FOR INSERT WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: jvc_pools Admins can insert pools; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can insert pools" ON public.jvc_pools FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: user_roles Admins can insert roles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can insert roles" ON public.user_roles FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: ip_blocklist Admins can manage IP blocklist; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage IP blocklist" ON public.ip_blocklist TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: bonus_campaigns Admins can manage bonus campaigns; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage bonus campaigns" ON public.bonus_campaigns TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: deposit_monitors Admins can manage deposits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage deposits" ON public.deposit_monitors USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: geo_settings Admins can manage geo settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage geo settings" ON public.geo_settings TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: owner_withdrawals Admins can manage owner withdrawals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage owner withdrawals" ON public.owner_withdrawals USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: platform_wallets Admins can manage platform wallets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage platform wallets" ON public.platform_wallets USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: platform_revenue Admins can manage revenue; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can manage revenue" ON public.platform_revenue USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: wallets Admins can update all wallets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update all wallets" ON public.wallets FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: admin_casino_config Admins can update casino config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update casino config" ON public.admin_casino_config FOR UPDATE USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: crypto_deposits Admins can update deposits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update deposits" ON public.crypto_deposits FOR UPDATE USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: jackpots Admins can update jackpots; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update jackpots" ON public.jackpots FOR UPDATE USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: jvc_pools Admins can update pools; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update pools" ON public.jvc_pools FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: portfolios Admins can update portfolios; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update portfolios" ON public.portfolios FOR UPDATE USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: transactions Admins can update transactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update transactions" ON public.transactions FOR UPDATE USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: crypto_withdrawals Admins can update withdrawals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update withdrawals" ON public.crypto_withdrawals FOR UPDATE USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: wallet_withdrawals Admins can update withdrawals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update withdrawals" ON public.wallet_withdrawals FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: ip_blocklist Admins can view IP blocklist; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view IP blocklist" ON public.ip_blocklist FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: audit_logs Admins can view all audit logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all audit logs" ON public.audit_logs FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: user_deposit_addresses Admins can view all deposit addresses; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all deposit addresses" ON public.user_deposit_addresses FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: crypto_deposits Admins can view all deposits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all deposits" ON public.crypto_deposits FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: deposit_monitors Admins can view all deposits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all deposits" ON public.deposit_monitors FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: service_inquiries Admins can view all inquiries; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all inquiries" ON public.service_inquiries FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: profiles Admins can view all profiles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all profiles" ON public.profiles FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: razorpay_orders Admins can view all razorpay orders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all razorpay orders" ON public.razorpay_orders FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: user_roles Admins can view all roles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all roles" ON public.user_roles FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: transactions Admins can view all transactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all transactions" ON public.transactions FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: wallet_transactions Admins can view all transactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all transactions" ON public.wallet_transactions FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: wallets Admins can view all wallets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all wallets" ON public.wallets FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: crypto_withdrawals Admins can view all withdrawals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all withdrawals" ON public.crypto_withdrawals FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: wallet_withdrawals Admins can view all withdrawals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view all withdrawals" ON public.wallet_withdrawals FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: geo_settings Admins can view geo_settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view geo_settings" ON public.geo_settings FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: admin_login_attempts Admins can view login attempts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view login attempts" ON public.admin_login_attempts FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: owner_withdrawals Admins can view owner withdrawals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view owner withdrawals" ON public.owner_withdrawals FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: platform_wallets Admins can view platform wallets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view platform wallets" ON public.platform_wallets FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: jvc_pools Admins can view pools; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view pools" ON public.jvc_pools FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: platform_revenue Admins can view revenue; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view revenue" ON public.platform_revenue FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: blog_posts Admins have full blog access; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins have full blog access" ON public.blog_posts TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: chat_messages Admins manage chat; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins manage chat" ON public.chat_messages TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: bonus_claims Admins manage claims; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins manage claims" ON public.bonus_claims TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: kyc_submissions Admins manage kyc; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins manage kyc" ON public.kyc_submissions TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: payment_gateway_keys Admins manage payment keys; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins manage payment keys" ON public.payment_gateway_keys USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: platform_fees Admins manage platform_fees; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins manage platform_fees" ON public.platform_fees USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: paypal_unmatched_payments Admins manage unmatched paypal payments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins manage unmatched paypal payments" ON public.paypal_unmatched_payments TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: upi_deposits Admins manage upi deposits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins manage upi deposits" ON public.upi_deposits FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: audit_logs Admins read audit logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read audit logs" ON public.audit_logs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: platform_revenue_entries Admins read revenue entries; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read revenue entries" ON public.platform_revenue_entries FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: deposit_scan_state Admins read scan state; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins read scan state" ON public.deposit_scan_state FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: payout_requests Admins update payout requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins update payout requests" ON public.payout_requests FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: casino_bets Admins view all casino bets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view all casino bets" ON public.casino_bets FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: casino_transactions Admins view all casino transactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view all casino transactions" ON public.casino_transactions FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: casino_wallets Admins view all casino wallets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view all casino wallets" ON public.casino_wallets FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: ccavenue_orders Admins view all ccavenue orders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view all ccavenue orders" ON public.ccavenue_orders FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: crash_bets Admins view all crash bets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view all crash bets" ON public.crash_bets FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: user_deposit_addresses Admins view all deposit addresses; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view all deposit addresses" ON public.user_deposit_addresses FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: fiat_topups Admins view all fiat topups; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view all fiat topups" ON public.fiat_topups FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: jackpot_wins Admins view all jackpot wins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view all jackpot wins" ON public.jackpot_wins FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: upi_deposits Admins view all upi deposits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view all upi deposits" ON public.upi_deposits FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: crash_rounds Admins view completed crash rounds; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view completed crash rounds" ON public.crash_rounds FOR SELECT TO authenticated USING ((public.has_role(auth.uid(), 'admin'::public.app_role) AND (status = 'completed'::text)));


--
-- Name: game_sessions Admins view completed game sessions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view completed game sessions" ON public.game_sessions FOR SELECT TO authenticated USING ((public.has_role(auth.uid(), 'admin'::public.app_role) AND (status = 'completed'::text)));


--
-- Name: sweep_attempts Admins view sweep attempts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view sweep attempts" ON public.sweep_attempts FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: sweep_runs Admins view sweep runs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins view sweep runs" ON public.sweep_runs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: blog_posts Anyone can read published blog posts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Anyone can read published blog posts" ON public.blog_posts FOR SELECT USING ((status = 'published'::text));


--
-- Name: service_inquiries Anyone can submit service inquiries; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Anyone can submit service inquiries" ON public.service_inquiries FOR INSERT WITH CHECK (((length(name) > 0) AND (length(name) <= 500) AND (length(email) > 0) AND (length(email) <= 500) AND (length(message) > 0) AND (length(message) <= 5000) AND (length(service_id) > 0) AND (length(service_id) <= 200)));


--
-- Name: jackpots Anyone can view jackpots; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Anyone can view jackpots" ON public.jackpots FOR SELECT USING (true);


--
-- Name: geo_settings Authenticated can read geo block status; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Authenticated can read geo block status" ON public.geo_settings FOR SELECT TO authenticated, anon USING (true);


--
-- Name: crash_rounds Authenticated can view completed crash rounds; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Authenticated can view completed crash rounds" ON public.crash_rounds FOR SELECT TO authenticated USING ((status = 'completed'::text));


--
-- Name: chat_messages Authenticated read chat; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Authenticated read chat" ON public.chat_messages FOR SELECT TO authenticated USING (true);


--
-- Name: notifications Block client delete on notifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client delete on notifications" ON public.notifications AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: user_deposit_addresses Block client deletes on deposit addresses; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client deletes on deposit addresses" ON public.user_deposit_addresses AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: notifications Block client insert on notifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client insert on notifications" ON public.notifications AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: user_deposit_addresses Block client inserts on deposit addresses; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client inserts on deposit addresses" ON public.user_deposit_addresses AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: notifications Block client update on notifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client update on notifications" ON public.notifications AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: user_deposit_addresses Block client updates on deposit addresses; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client updates on deposit addresses" ON public.user_deposit_addresses AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: sweep_attempts Block client writes sweep attempts del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client writes sweep attempts del" ON public.sweep_attempts AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: sweep_attempts Block client writes sweep attempts ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client writes sweep attempts ins" ON public.sweep_attempts AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: sweep_attempts Block client writes sweep attempts upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client writes sweep attempts upd" ON public.sweep_attempts AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: sweep_runs Block client writes sweep runs del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client writes sweep runs del" ON public.sweep_runs AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: sweep_runs Block client writes sweep runs ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client writes sweep runs ins" ON public.sweep_runs AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: sweep_runs Block client writes sweep runs upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client writes sweep runs upd" ON public.sweep_runs AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: paypal_unmatched_payments Block client writes unmatched paypal payments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block client writes unmatched paypal payments" ON public.paypal_unmatched_payments AS RESTRICTIVE TO authenticated, anon USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: casino_bets Block direct client deletes on casino_bets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client deletes on casino_bets" ON public.casino_bets AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: crash_bets Block direct client deletes on crash_bets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client deletes on crash_bets" ON public.crash_bets AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: crypto_withdrawals Block direct client deletes on crypto_withdrawals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client deletes on crypto_withdrawals" ON public.crypto_withdrawals AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: jackpot_wins Block direct client deletes on jackpot_wins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client deletes on jackpot_wins" ON public.jackpot_wins AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: payout_requests Block direct client deletes on payout_requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client deletes on payout_requests" ON public.payout_requests AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: upi_deposits Block direct client deletes on upi_deposits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client deletes on upi_deposits" ON public.upi_deposits AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: casino_bets Block direct client inserts on casino_bets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client inserts on casino_bets" ON public.casino_bets AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: crash_bets Block direct client inserts on crash_bets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client inserts on crash_bets" ON public.crash_bets AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: crypto_withdrawals Block direct client inserts on crypto_withdrawals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client inserts on crypto_withdrawals" ON public.crypto_withdrawals AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: jackpot_wins Block direct client inserts on jackpot_wins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client inserts on jackpot_wins" ON public.jackpot_wins AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: payout_requests Block direct client inserts on payout_requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client inserts on payout_requests" ON public.payout_requests AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: casino_bets Block direct client updates on casino_bets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client updates on casino_bets" ON public.casino_bets AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: crash_bets Block direct client updates on crash_bets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client updates on crash_bets" ON public.crash_bets AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: jackpot_wins Block direct client updates on jackpot_wins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client updates on jackpot_wins" ON public.jackpot_wins AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: payout_requests Block direct client updates on payout_requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client updates on payout_requests" ON public.payout_requests AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: upi_deposits Block direct client updates on upi_deposits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client updates on upi_deposits" ON public.upi_deposits AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: crypto_withdrawals Block direct client updates on withdrawals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block direct client updates on withdrawals" ON public.crypto_withdrawals AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: user_roles Block user_roles updates; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Block user_roles updates" ON public.user_roles AS RESTRICTIVE FOR UPDATE TO authenticated USING (false);


--
-- Name: crash_rounds Deny SELECT on active crash rounds; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Deny SELECT on active crash rounds" ON public.crash_rounds AS RESTRICTIVE FOR SELECT TO authenticated USING ((status = 'completed'::text));


--
-- Name: audit_logs Deny direct inserts on audit_logs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Deny direct inserts on audit_logs" ON public.audit_logs AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: admin_casino_config Only admins can read casino config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Only admins can read casino config" ON public.admin_casino_config FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: payment_gateway_keys Restrict payment_gateway_keys SELECT to admins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Restrict payment_gateway_keys SELECT to admins" ON public.payment_gateway_keys AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: user_roles Restrict user_roles deletes to admins only; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Restrict user_roles deletes to admins only" ON public.user_roles AS RESTRICTIVE FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: user_roles Restrict user_roles inserts to admins only; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Restrict user_roles inserts to admins only" ON public.user_roles AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: email_send_log Service role can insert send log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role can insert send log" ON public.email_send_log FOR INSERT WITH CHECK ((auth.role() = 'service_role'::text));


--
-- Name: suppressed_emails Service role can insert suppressed emails; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role can insert suppressed emails" ON public.suppressed_emails FOR INSERT WITH CHECK ((auth.role() = 'service_role'::text));


--
-- Name: email_unsubscribe_tokens Service role can insert tokens; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role can insert tokens" ON public.email_unsubscribe_tokens FOR INSERT WITH CHECK ((auth.role() = 'service_role'::text));


--
-- Name: rate_limits Service role can manage rate limits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role can manage rate limits" ON public.rate_limits USING (false) WITH CHECK (false);


--
-- Name: email_send_state Service role can manage send state; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role can manage send state" ON public.email_send_state USING ((auth.role() = 'service_role'::text)) WITH CHECK ((auth.role() = 'service_role'::text));


--
-- Name: email_unsubscribe_tokens Service role can mark tokens as used; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role can mark tokens as used" ON public.email_unsubscribe_tokens FOR UPDATE USING ((auth.role() = 'service_role'::text)) WITH CHECK ((auth.role() = 'service_role'::text));


--
-- Name: email_send_log Service role can read send log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role can read send log" ON public.email_send_log FOR SELECT USING ((auth.role() = 'service_role'::text));


--
-- Name: suppressed_emails Service role can read suppressed emails; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role can read suppressed emails" ON public.suppressed_emails FOR SELECT USING ((auth.role() = 'service_role'::text));


--
-- Name: email_unsubscribe_tokens Service role can read tokens; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role can read tokens" ON public.email_unsubscribe_tokens FOR SELECT USING ((auth.role() = 'service_role'::text));


--
-- Name: email_send_log Service role can update send log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role can update send log" ON public.email_send_log FOR UPDATE USING ((auth.role() = 'service_role'::text)) WITH CHECK ((auth.role() = 'service_role'::text));


--
-- Name: two_factor_credentials Service role only access; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Service role only access" ON public.two_factor_credentials USING (false);


--
-- Name: crypto_deposits Users can create deposit requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create deposit requests" ON public.crypto_deposits FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: wallet_withdrawals Users can create own withdrawals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create own withdrawals" ON public.wallet_withdrawals FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id));


--
-- Name: jvc_investments Users can create their own investments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create their own investments" ON public.jvc_investments FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: bank_accounts Users can create their own payment methods; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create their own payment methods" ON public.bank_accounts FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: bank_accounts Users can delete their own payment methods; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can delete their own payment methods" ON public.bank_accounts FOR DELETE USING ((auth.uid() = user_id));


--
-- Name: profiles Users can insert their own profile; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can insert their own profile" ON public.profiles FOR INSERT TO authenticated WITH CHECK ((auth.uid() = id));


--
-- Name: casino_settings Users can insert their own settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can insert their own settings" ON public.casino_settings FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: portfolios Users can manage their own portfolio; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can manage their own portfolio" ON public.portfolios USING ((auth.uid() = user_id));


--
-- Name: stakes Users can manage their own stakes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can manage their own stakes" ON public.stakes USING ((auth.uid() = user_id));


--
-- Name: trading_positions Users can update SL/TP on own open positions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update SL/TP on own open positions" ON public.trading_positions FOR UPDATE TO authenticated USING (((auth.uid() = user_id) AND (status = 'open'::text))) WITH CHECK (((auth.uid() = user_id) AND (status = 'open'::text)));


--
-- Name: bank_accounts Users can update their own payment methods; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update their own payment methods" ON public.bank_accounts FOR UPDATE USING ((auth.uid() = user_id));


--
-- Name: profiles Users can update their own profile; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update their own profile" ON public.profiles FOR UPDATE TO authenticated USING ((auth.uid() = id));


--
-- Name: casino_settings Users can update their own settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update their own settings" ON public.casino_settings FOR UPDATE USING ((auth.uid() = user_id));


--
-- Name: user_deposit_addresses Users can view own deposit addresses; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view own deposit addresses" ON public.user_deposit_addresses FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: deposit_monitors Users can view own deposits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view own deposits" ON public.deposit_monitors FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: paypal_payment_intents Users can view own paypal intents; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view own paypal intents" ON public.paypal_payment_intents FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: wallet_transactions Users can view own transactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view own transactions" ON public.wallet_transactions FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: wallets Users can view own wallet; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view own wallet" ON public.wallets FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: wallet_withdrawals Users can view own withdrawals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view own withdrawals" ON public.wallet_withdrawals FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: crypto_deposits Users can view their own deposits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own deposits" ON public.crypto_deposits FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: jvc_investments Users can view their own investments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own investments" ON public.jvc_investments FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: bank_accounts Users can view their own payment methods; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own payment methods" ON public.bank_accounts FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: portfolios Users can view their own portfolio; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own portfolio" ON public.portfolios FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: trading_positions Users can view their own positions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own positions" ON public.trading_positions FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: profiles Users can view their own profile; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own profile" ON public.profiles FOR SELECT TO authenticated USING ((auth.uid() = id));


--
-- Name: rate_limits Users can view their own rate limits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own rate limits" ON public.rate_limits FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: user_roles Users can view their own roles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own roles" ON public.user_roles FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: casino_settings Users can view their own settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own settings" ON public.casino_settings FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: stakes Users can view their own stakes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own stakes" ON public.stakes FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: transactions Users can view their own transactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own transactions" ON public.transactions FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: crypto_withdrawals Users can view their own withdrawals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own withdrawals" ON public.crypto_withdrawals FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: upi_deposits Users create own upi deposits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users create own upi deposits" ON public.upi_deposits FOR INSERT TO authenticated WITH CHECK (((auth.uid() = user_id) AND (status = 'pending'::text)));


--
-- Name: kyc_submissions Users insert own kyc; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users insert own kyc" ON public.kyc_submissions FOR INSERT TO authenticated WITH CHECK (((user_id = auth.uid()) AND (status = 'pending'::text)));


--
-- Name: notification_reads Users mark own notifications read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users mark own notifications read" ON public.notification_reads FOR INSERT TO authenticated WITH CHECK ((user_id = auth.uid()));


--
-- Name: chat_messages Users post own chat; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users post own chat" ON public.chat_messages FOR INSERT TO authenticated WITH CHECK (((auth.uid() = user_id) AND (username = COALESCE(( SELECT profiles.display_name
   FROM public.profiles
  WHERE (profiles.id = auth.uid())), ( SELECT profiles.full_name
   FROM public.profiles
  WHERE (profiles.id = auth.uid())), ( SELECT profiles.email
   FROM public.profiles
  WHERE (profiles.id = auth.uid()))))));


--
-- Name: notifications Users read own and broadcast notifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users read own and broadcast notifications" ON public.notifications FOR SELECT TO authenticated USING (((user_id IS NULL) OR (user_id = auth.uid()) OR public.has_role(auth.uid(), 'admin'::public.app_role)));


--
-- Name: notification_reads Users read own notification reads; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users read own notification reads" ON public.notification_reads FOR SELECT TO authenticated USING ((user_id = auth.uid()));


--
-- Name: payout_requests Users read own payout requests; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users read own payout requests" ON public.payout_requests FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR public.has_role(auth.uid(), 'admin'::public.app_role)));


--
-- Name: kyc_submissions Users update own pending kyc; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users update own pending kyc" ON public.kyc_submissions FOR UPDATE TO authenticated USING (((user_id = auth.uid()) AND (status = 'pending'::text))) WITH CHECK (((user_id = auth.uid()) AND (status = 'pending'::text)));


--
-- Name: casino_bets Users view own casino bets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own casino bets" ON public.casino_bets FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: casino_transactions Users view own casino transactions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own casino transactions" ON public.casino_transactions FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: casino_wallets Users view own casino wallet; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own casino wallet" ON public.casino_wallets FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: ccavenue_orders Users view own ccavenue orders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own ccavenue orders" ON public.ccavenue_orders FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: bonus_claims Users view own claims; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own claims" ON public.bonus_claims FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR public.has_role(auth.uid(), 'admin'::public.app_role)));


--
-- Name: game_sessions Users view own completed game sessions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own completed game sessions" ON public.game_sessions FOR SELECT TO authenticated USING (((auth.uid() = user_id) AND (status = 'completed'::text)));


--
-- Name: crash_bets Users view own crash bets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own crash bets" ON public.crash_bets FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: user_deposit_addresses Users view own deposit addresses; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own deposit addresses" ON public.user_deposit_addresses FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: fiat_topups Users view own fiat topups; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own fiat topups" ON public.fiat_topups FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: jackpot_wins Users view own jackpot wins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own jackpot wins" ON public.jackpot_wins FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: kyc_submissions Users view own kyc; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own kyc" ON public.kyc_submissions FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR public.has_role(auth.uid(), 'admin'::public.app_role)));


--
-- Name: fair_seeds Users view own revealed fair seeds; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own revealed fair seeds" ON public.fair_seeds FOR SELECT TO authenticated USING (((user_id = auth.uid()) AND (is_active = false)));


--
-- Name: upi_deposits Users view own upi deposits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users view own upi deposits" ON public.upi_deposits FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: ledger_attestations admin read attestations; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admin read attestations" ON public.ledger_attestations FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: ledger_chain_heads admin read chain heads; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admin read chain heads" ON public.ledger_chain_heads FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: convergence_diffs admin read convergence_diffs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admin read convergence_diffs" ON public.convergence_diffs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: dual_path_log admin read dual_path_log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admin read dual_path_log" ON public.dual_path_log FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: reconcile_runs admin read reconcile_runs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admin read reconcile_runs" ON public.reconcile_runs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: wallet_balance_snapshot_pre_v2 admin read snapshot; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admin read snapshot" ON public.wallet_balance_snapshot_pre_v2 FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: wallet_balance_snapshot_daily admin read snapshots; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admin read snapshots" ON public.wallet_balance_snapshot_daily FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: admin_casino_config; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_casino_config ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_financial_actions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_financial_actions ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_login_attempts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_login_attempts ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_pin_credentials; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_pin_credentials ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_pin_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_pin_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: referral_rewards admins manage referral_rewards; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins manage referral_rewards" ON public.referral_rewards USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: telegram_channels admins manage telegram_channels; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins manage telegram_channels" ON public.telegram_channels USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: admin_financial_actions admins read admin_financial_actions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins read admin_financial_actions" ON public.admin_financial_actions FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: sports_bets admins read all sports bets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins read all sports bets" ON public.sports_bets FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: anomaly_events admins read anomaly_events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins read anomaly_events" ON public.anomaly_events FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: engine_circuit_breakers admins read breakers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins read breakers" ON public.engine_circuit_breakers FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: telegram_channel_broadcasts admins read telegram_channel_broadcasts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins read telegram_channel_broadcasts" ON public.telegram_channel_broadcasts FOR SELECT USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: telegram_dead_letter admins read tg dead letter; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins read tg dead letter" ON public.telegram_dead_letter FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: telegram_delivery_log admins read tg delivery log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins read tg delivery log" ON public.telegram_delivery_log FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: containment_thresholds admins read thresholds; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins read thresholds" ON public.containment_thresholds FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: telegram_dead_letter admins update tg dead letter; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins update tg dead letter" ON public.telegram_dead_letter FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: engine_circuit_breakers admins write breakers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins write breakers" ON public.engine_circuit_breakers TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: containment_thresholds admins write thresholds; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "admins write thresholds" ON public.containment_thresholds TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: payout_holds admins_manage_holds; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admins_manage_holds ON public.payout_holds TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: system_config admins_read_system_config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admins_read_system_config ON public.system_config FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: ai_audit_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_audit_log ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_audit_log ai_audit_log_admin_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ai_audit_log_admin_select ON public.ai_audit_log FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: ai_audit_log ai_audit_log_no_client_writes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ai_audit_log_no_client_writes ON public.ai_audit_log FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: anomaly_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.anomaly_events ENABLE ROW LEVEL SECURITY;

--
-- Name: sports_fixtures anyone can read fixtures; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "anyone can read fixtures" ON public.sports_fixtures FOR SELECT TO authenticated, anon USING (true);


--
-- Name: audit_logs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: bank_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: blog_posts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;

--
-- Name: bonus_campaigns; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bonus_campaigns ENABLE ROW LEVEL SECURITY;

--
-- Name: bonus_claims; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bonus_claims ENABLE ROW LEVEL SECURITY;

--
-- Name: c7_cards_games; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.c7_cards_games ENABLE ROW LEVEL SECURITY;

--
-- Name: casino_bets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.casino_bets ENABLE ROW LEVEL SECURITY;

--
-- Name: casino_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.casino_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: casino_transactions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.casino_transactions ENABLE ROW LEVEL SECURITY;

--
-- Name: casino_wallets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.casino_wallets ENABLE ROW LEVEL SECURITY;

--
-- Name: ccavenue_orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ccavenue_orders ENABLE ROW LEVEL SECURITY;

--
-- Name: chat_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: containment_thresholds; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.containment_thresholds ENABLE ROW LEVEL SECURITY;

--
-- Name: convergence_diffs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.convergence_diffs ENABLE ROW LEVEL SECURITY;

--
-- Name: crash_bets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.crash_bets ENABLE ROW LEVEL SECURITY;

--
-- Name: crash_rounds; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.crash_rounds ENABLE ROW LEVEL SECURITY;

--
-- Name: crypto_deposits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.crypto_deposits ENABLE ROW LEVEL SECURITY;

--
-- Name: crypto_withdrawals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.crypto_withdrawals ENABLE ROW LEVEL SECURITY;

--
-- Name: daily_bonus_claims; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.daily_bonus_claims ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_pin_credentials deny all admin_pin_credentials delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all admin_pin_credentials delete" ON public.admin_pin_credentials AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: admin_pin_credentials deny all admin_pin_credentials insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all admin_pin_credentials insert" ON public.admin_pin_credentials AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: admin_pin_credentials deny all admin_pin_credentials select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all admin_pin_credentials select" ON public.admin_pin_credentials AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (false);


--
-- Name: admin_pin_credentials deny all admin_pin_credentials update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all admin_pin_credentials update" ON public.admin_pin_credentials AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: idempotency_keys deny all client access idempotency_keys; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all client access idempotency_keys" ON public.idempotency_keys AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: deposit_scan_state deny all client writes scan state; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all client writes scan state" ON public.deposit_scan_state AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: admin_login_attempts deny all delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all delete" ON public.admin_login_attempts AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: admin_pin_sessions deny all delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all delete" ON public.admin_pin_sessions AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: wallet_transactions deny all delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all delete" ON public.wallet_transactions AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: telegram_link_tokens deny all delete tokens; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all delete tokens" ON public.telegram_link_tokens AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: admin_login_attempts deny all insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all insert" ON public.admin_login_attempts AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: admin_pin_sessions deny all insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all insert" ON public.admin_pin_sessions AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: wallet_transactions deny all insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all insert" ON public.wallet_transactions AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: telegram_link_tokens deny all insert tokens; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all insert tokens" ON public.telegram_link_tokens AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: phone_otp_codes deny all otp delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all otp delete" ON public.phone_otp_codes AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: phone_otp_codes deny all otp insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all otp insert" ON public.phone_otp_codes AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: phone_otp_codes deny all otp select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all otp select" ON public.phone_otp_codes AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (false);


--
-- Name: phone_otp_codes deny all otp update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all otp update" ON public.phone_otp_codes AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: phone_auth_secrets deny all phone_auth_secrets delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all phone_auth_secrets delete" ON public.phone_auth_secrets AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: phone_auth_secrets deny all phone_auth_secrets insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all phone_auth_secrets insert" ON public.phone_auth_secrets AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: phone_auth_secrets deny all phone_auth_secrets select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all phone_auth_secrets select" ON public.phone_auth_secrets AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (false);


--
-- Name: phone_auth_secrets deny all phone_auth_secrets update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all phone_auth_secrets update" ON public.phone_auth_secrets AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: platform_wallet_keys deny all platform_wallet_keys delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all platform_wallet_keys delete" ON public.platform_wallet_keys AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: platform_wallet_keys deny all platform_wallet_keys insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all platform_wallet_keys insert" ON public.platform_wallet_keys AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: platform_wallet_keys deny all platform_wallet_keys select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all platform_wallet_keys select" ON public.platform_wallet_keys AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (false);


--
-- Name: platform_wallet_keys deny all platform_wallet_keys update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all platform_wallet_keys update" ON public.platform_wallet_keys AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: admin_pin_sessions deny all select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all select" ON public.admin_pin_sessions AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (false);


--
-- Name: telegram_link_tokens deny all select tokens; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all select tokens" ON public.telegram_link_tokens AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (false);


--
-- Name: admin_login_attempts deny all update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all update" ON public.admin_login_attempts AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: admin_pin_sessions deny all update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all update" ON public.admin_pin_sessions AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: wallet_transactions deny all update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all update" ON public.wallet_transactions AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: telegram_link_tokens deny all update tokens; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny all update tokens" ON public.telegram_link_tokens AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: admin_casino_config deny anon admin_casino_config select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny anon admin_casino_config select" ON public.admin_casino_config AS RESTRICTIVE FOR SELECT TO anon USING (false);


--
-- Name: casino_transactions deny client casino_transactions delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client casino_transactions delete" ON public.casino_transactions AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: casino_transactions deny client casino_transactions insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client casino_transactions insert" ON public.casino_transactions AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: casino_transactions deny client casino_transactions update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client casino_transactions update" ON public.casino_transactions AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: casino_wallets deny client casino_wallets delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client casino_wallets delete" ON public.casino_wallets AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: casino_wallets deny client casino_wallets insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client casino_wallets insert" ON public.casino_wallets AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: casino_wallets deny client casino_wallets update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client casino_wallets update" ON public.casino_wallets AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: crypto_deposits deny client crypto_deposits insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client crypto_deposits insert" ON public.crypto_deposits AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: fiat_topups deny client fiat_topups delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client fiat_topups delete" ON public.fiat_topups AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: fiat_topups deny client fiat_topups insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client fiat_topups insert" ON public.fiat_topups AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: fiat_topups deny client fiat_topups update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client fiat_topups update" ON public.fiat_topups AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: sports_fixtures deny client fixture deletes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client fixture deletes" ON public.sports_fixtures AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: sports_fixtures deny client fixture inserts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client fixture inserts" ON public.sports_fixtures AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: sports_fixtures deny client fixture updates; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client fixture updates" ON public.sports_fixtures AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: payout_holds deny client holds write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client holds write" ON public.payout_holds AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: jvc_investments deny client jvc_investments insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client jvc_investments insert" ON public.jvc_investments AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: mines_games deny client mines write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client mines write" ON public.mines_games AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: portfolios deny client portfolios delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client portfolios delete" ON public.portfolios AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: portfolios deny client portfolios insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client portfolios insert" ON public.portfolios AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: portfolios deny client portfolios update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client portfolios update" ON public.portfolios AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: user_rate_limits deny client rate_limits write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client rate_limits write" ON public.user_rate_limits AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: sports_bets deny client sports_bets delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client sports_bets delete" ON public.sports_bets AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: sports_bets deny client sports_bets insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client sports_bets insert" ON public.sports_bets AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: sports_bets deny client sports_bets update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client sports_bets update" ON public.sports_bets AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: stakes deny client stakes delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client stakes delete" ON public.stakes AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: stakes deny client stakes insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client stakes insert" ON public.stakes AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: stakes deny client stakes update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client stakes update" ON public.stakes AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: system_config deny client system_config write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client system_config write" ON public.system_config AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: trading_positions deny client trading_positions delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client trading_positions delete" ON public.trading_positions AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: trading_positions deny client trading_positions insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client trading_positions insert" ON public.trading_positions AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: transactions deny client transactions delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client transactions delete" ON public.transactions AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: transactions deny client transactions insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client transactions insert" ON public.transactions AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: wallets deny client wallets delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client wallets delete" ON public.wallets AS RESTRICTIVE FOR DELETE TO authenticated, anon USING (false);


--
-- Name: wallets deny client wallets insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client wallets insert" ON public.wallets AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: admin_financial_actions deny client writes admin_financial_actions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client writes admin_financial_actions" ON public.admin_financial_actions AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: ledger_attestations deny client writes attestations; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client writes attestations" ON public.ledger_attestations AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: ledger_chain_heads deny client writes chain heads; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client writes chain heads" ON public.ledger_chain_heads AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: convergence_diffs deny client writes convergence_diffs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client writes convergence_diffs" ON public.convergence_diffs AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: dual_path_log deny client writes dual_path_log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client writes dual_path_log" ON public.dual_path_log AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: reconcile_runs deny client writes reconcile_runs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client writes reconcile_runs" ON public.reconcile_runs AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: wallet_balance_snapshot_pre_v2 deny client writes snapshot; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client writes snapshot" ON public.wallet_balance_snapshot_pre_v2 AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: wallet_balance_snapshot_daily deny client writes snapshots; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny client writes snapshots" ON public.wallet_balance_snapshot_daily AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: admin_casino_config deny direct client inserts admin_casino_config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny direct client inserts admin_casino_config" ON public.admin_casino_config AS RESTRICTIVE FOR INSERT TO authenticated, anon WITH CHECK (false);


--
-- Name: admin_casino_config deny direct client updates admin_casino_config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny direct client updates admin_casino_config" ON public.admin_casino_config AS RESTRICTIVE FOR UPDATE TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: bonus_campaigns deny non-admin select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "deny non-admin select" ON public.bonus_campaigns AS RESTRICTIVE FOR SELECT TO authenticated, anon USING (public.has_role(auth.uid(), 'admin'::public.app_role));


--
-- Name: deposit_monitors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.deposit_monitors ENABLE ROW LEVEL SECURITY;

--
-- Name: deposit_scan_state; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.deposit_scan_state ENABLE ROW LEVEL SECURITY;

--
-- Name: dual_path_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dual_path_log ENABLE ROW LEVEL SECURITY;

--
-- Name: email_otps; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_otps ENABLE ROW LEVEL SECURITY;

--
-- Name: email_send_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_send_log ENABLE ROW LEVEL SECURITY;

--
-- Name: email_send_state; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_send_state ENABLE ROW LEVEL SECURITY;

--
-- Name: email_unsubscribe_tokens; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_unsubscribe_tokens ENABLE ROW LEVEL SECURITY;

--
-- Name: engine_circuit_breakers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.engine_circuit_breakers ENABLE ROW LEVEL SECURITY;

--
-- Name: fair_seeds; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fair_seeds ENABLE ROW LEVEL SECURITY;

--
-- Name: fiat_topups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fiat_topups ENABLE ROW LEVEL SECURITY;

--
-- Name: game_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.game_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: geo_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.geo_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: idempotency_keys; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;

--
-- Name: ip_blocklist; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ip_blocklist ENABLE ROW LEVEL SECURITY;

--
-- Name: jackpot_wins; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jackpot_wins ENABLE ROW LEVEL SECURITY;

--
-- Name: jackpots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jackpots ENABLE ROW LEVEL SECURITY;

--
-- Name: jvc_investments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jvc_investments ENABLE ROW LEVEL SECURITY;

--
-- Name: jvc_pools; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jvc_pools ENABLE ROW LEVEL SECURITY;

--
-- Name: kyc_submissions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kyc_submissions ENABLE ROW LEVEL SECURITY;

--
-- Name: ledger_attestations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ledger_attestations ENABLE ROW LEVEL SECURITY;

--
-- Name: ledger_chain_heads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ledger_chain_heads ENABLE ROW LEVEL SECURITY;

--
-- Name: mines_games; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mines_games ENABLE ROW LEVEL SECURITY;

--
-- Name: email_otps no_direct_access_email_otps; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY no_direct_access_email_otps ON public.email_otps TO authenticated, anon USING (false) WITH CHECK (false);


--
-- Name: c7_cards_games no_direct_writes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY no_direct_writes ON public.c7_cards_games TO authenticated USING (false) WITH CHECK (false);


--
-- Name: notification_reads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;

--
-- Name: notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: owner_withdrawals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.owner_withdrawals ENABLE ROW LEVEL SECURITY;

--
-- Name: c7_cards_games owners_select_own_games; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owners_select_own_games ON public.c7_cards_games FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: payment_gateway_keys; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payment_gateway_keys ENABLE ROW LEVEL SECURITY;

--
-- Name: payout_holds; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payout_holds ENABLE ROW LEVEL SECURITY;

--
-- Name: payout_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payout_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: paypal_payment_intents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.paypal_payment_intents ENABLE ROW LEVEL SECURITY;

--
-- Name: paypal_unmatched_payments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.paypal_unmatched_payments ENABLE ROW LEVEL SECURITY;

--
-- Name: phone_auth_secrets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.phone_auth_secrets ENABLE ROW LEVEL SECURITY;

--
-- Name: phone_otp_codes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.phone_otp_codes ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_fees; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_fees ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_revenue; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_revenue ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_revenue_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_revenue_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_wallet_keys; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_wallet_keys ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_wallets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_wallets ENABLE ROW LEVEL SECURITY;

--
-- Name: portfolios; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.portfolios ENABLE ROW LEVEL SECURITY;

--
-- Name: profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: rate_limits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

--
-- Name: razorpay_orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.razorpay_orders ENABLE ROW LEVEL SECURITY;

--
-- Name: reconcile_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reconcile_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: referral_rewards; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.referral_rewards ENABLE ROW LEVEL SECURITY;

--
-- Name: referrals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;

--
-- Name: c7_cards_games restrict c7cards select to completed; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "restrict c7cards select to completed" ON public.c7_cards_games AS RESTRICTIVE FOR SELECT TO authenticated USING ((status = 'completed'::text));


--
-- Name: mines_games restrict mines select to completed; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "restrict mines select to completed" ON public.mines_games AS RESTRICTIVE FOR SELECT TO authenticated USING ((status <> 'active'::text));


--
-- Name: game_sessions restrict select to completed only; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "restrict select to completed only" ON public.game_sessions AS RESTRICTIVE FOR SELECT TO authenticated, anon USING ((status = 'completed'::text));


--
-- Name: service_inquiries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.service_inquiries ENABLE ROW LEVEL SECURITY;

--
-- Name: sports_bets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sports_bets ENABLE ROW LEVEL SECURITY;

--
-- Name: sports_fixtures; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sports_fixtures ENABLE ROW LEVEL SECURITY;

--
-- Name: stakes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.stakes ENABLE ROW LEVEL SECURITY;

--
-- Name: suppressed_emails; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.suppressed_emails ENABLE ROW LEVEL SECURITY;

--
-- Name: sweep_attempts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sweep_attempts ENABLE ROW LEVEL SECURITY;

--
-- Name: sweep_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sweep_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: system_config; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.system_config ENABLE ROW LEVEL SECURITY;

--
-- Name: telegram_channel_broadcasts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.telegram_channel_broadcasts ENABLE ROW LEVEL SECURITY;

--
-- Name: telegram_channels; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.telegram_channels ENABLE ROW LEVEL SECURITY;

--
-- Name: telegram_dead_letter; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.telegram_dead_letter ENABLE ROW LEVEL SECURITY;

--
-- Name: telegram_delivery_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.telegram_delivery_log ENABLE ROW LEVEL SECURITY;

--
-- Name: telegram_link_tokens; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.telegram_link_tokens ENABLE ROW LEVEL SECURITY;

--
-- Name: trading_positions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.trading_positions ENABLE ROW LEVEL SECURITY;

--
-- Name: transactions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

--
-- Name: two_factor_credentials; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.two_factor_credentials ENABLE ROW LEVEL SECURITY;

--
-- Name: upi_deposits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.upi_deposits ENABLE ROW LEVEL SECURITY;

--
-- Name: user_deposit_addresses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_deposit_addresses ENABLE ROW LEVEL SECURITY;

--
-- Name: user_rate_limits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_rate_limits ENABLE ROW LEVEL SECURITY;

--
-- Name: user_roles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

--
-- Name: razorpay_orders users read own razorpay orders; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "users read own razorpay orders" ON public.razorpay_orders FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: wheel_spins users read own spins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "users read own spins" ON public.wheel_spins FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: sports_bets users read own sports bets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "users read own sports bets" ON public.sports_bets FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: referral_rewards users see own referrals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "users see own referrals" ON public.referral_rewards FOR SELECT USING (((auth.uid() = referrer_user_id) OR (auth.uid() = referred_user_id)));


--
-- Name: payout_holds users_read_own_holds; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_read_own_holds ON public.payout_holds FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: mines_games users_read_own_mines; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_read_own_mines ON public.mines_games FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: user_rate_limits users_read_own_rate_limits; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_read_own_rate_limits ON public.user_rate_limits FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: daily_bonus_claims users_see_own_bonuses; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_see_own_bonuses ON public.daily_bonus_claims FOR SELECT TO authenticated USING ((user_id = auth.uid()));


--
-- Name: referrals users_see_own_referrals; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_see_own_referrals ON public.referrals FOR SELECT TO authenticated USING (((referrer_id = auth.uid()) OR (referee_id = auth.uid())));


--
-- Name: wallet_balance_snapshot_daily; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.wallet_balance_snapshot_daily ENABLE ROW LEVEL SECURITY;

--
-- Name: wallet_balance_snapshot_pre_v2; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.wallet_balance_snapshot_pre_v2 ENABLE ROW LEVEL SECURITY;

--
-- Name: wallet_transactions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;

--
-- Name: wallet_withdrawals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.wallet_withdrawals ENABLE ROW LEVEL SECURITY;

--
-- Name: wallet_withdrawals wallet_withdrawals_no_direct_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY wallet_withdrawals_no_direct_insert ON public.wallet_withdrawals AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: wallets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;

--
-- Name: wheel_spins; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.wheel_spins ENABLE ROW LEVEL SECURITY;

--
-- PostgreSQL database dump complete
--

\unrestrict YbkrSJfAfpqY44Oi5Wtf2CkBkadVtlI0aeDaRSO6WOSc3kU8AYiyXsrqg8Z1A6R

