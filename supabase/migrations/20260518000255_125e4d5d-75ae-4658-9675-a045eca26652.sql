
-- 1) Reset the fake seeded balances so the UI only shows real on-chain data.
UPDATE public.platform_wallets SET balance = 0;

-- 2) New columns for richer treasury display
ALTER TABLE public.platform_wallets
  ADD COLUMN IF NOT EXISTS label text,
  ADD COLUMN IF NOT EXISTS native_balance numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_synced_at timestamptz;

ALTER TABLE public.owner_withdrawals
  ADD COLUMN IF NOT EXISTS note text;

-- 3) Admin RPC: pending withdrawals + masked email
CREATE OR REPLACE FUNCTION public.admin_pending_withdrawals_with_profile(p_limit int DEFAULT 100)
RETURNS TABLE (
  id uuid, tx_code text, user_id uuid, masked_email text,
  chain text, to_address text, amount numeric, fee numeric,
  net_amount numeric, status text, tx_hash text, review_note text,
  created_at timestamptz, processed_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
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
END $$;

-- 4) Admin RPC: combined recent treasury transactions (IN / OUT / OWNER)
CREATE OR REPLACE FUNCTION public.admin_treasury_recent_tx(p_limit int DEFAULT 20)
RETURNS TABLE (
  direction text, id uuid, user_label text, chain text,
  amount numeric, status text, tx_hash text, address text, created_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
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
END $$;

-- 5) Admin RPC: small-batch auto-approver (returns list of ids for the edge fn to process)
CREATE OR REPLACE FUNCTION public.admin_list_small_pending_withdrawals(p_max_amount numeric DEFAULT 50)
RETURNS TABLE(id uuid, amount numeric, chain text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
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

-- 6) Admin RPC: upsert cold wallet (label, chain, address)
CREATE OR REPLACE FUNCTION public.admin_upsert_cold_wallet(p_chain text, p_address text, p_label text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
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

-- 7) Admin RPC: write live balance back from edge function
CREATE OR REPLACE FUNCTION public.admin_set_wallet_live_balance(
  p_chain text, p_wallet_type text, p_balance numeric, p_native numeric
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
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
