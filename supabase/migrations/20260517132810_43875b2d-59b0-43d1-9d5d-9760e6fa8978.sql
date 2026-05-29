
-- BONUS CLAIMS
CREATE TABLE IF NOT EXISTS public.bonus_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  campaign_id uuid NOT NULL REFERENCES public.bonus_campaigns(id) ON DELETE CASCADE,
  amount numeric NOT NULL,
  wagering_req numeric NOT NULL,
  wagered_so_far numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active',
  claimed_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (user_id, campaign_id)
);
ALTER TABLE public.bonus_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users view own claims" ON public.bonus_claims FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "Admins manage claims" ON public.bonus_claims FOR ALL TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

-- Public-facing promotions listing (campaign + my claim status)
CREATE OR REPLACE FUNCTION public.list_promotions_with_status()
RETURNS TABLE(
  id uuid, name text, amount numeric, wagering_req numeric, expiry timestamptz,
  max_users int, claimed_count int, is_active boolean,
  my_claim_id uuid, my_status text, my_wagered numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT bc.id, bc.name, bc.amount, bc.wagering_req, bc.expiry,
         bc.max_users, bc.claimed_count, bc.is_active,
         cl.id, cl.status, cl.wagered_so_far
  FROM public.bonus_campaigns bc
  LEFT JOIN public.bonus_claims cl
    ON cl.campaign_id = bc.id AND cl.user_id = auth.uid()
  WHERE bc.is_active = true
  ORDER BY bc.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.claim_promotion(p_campaign_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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

-- Admin bonus CRUD via RPC (table policies already cover, but expose helpers)
CREATE OR REPLACE FUNCTION public.admin_upsert_bonus(
  p_id uuid, p_name text, p_amount numeric, p_wagering numeric, p_expiry timestamptz, p_max_users int, p_active boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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

CREATE OR REPLACE FUNCTION public.admin_list_bonuses()
RETURNS SETOF public.bonus_campaigns LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.bonus_campaigns
  WHERE public.has_role(auth.uid(),'admin')
  ORDER BY created_at DESC;
$$;

-- RESPONSIBLE GAMING
CREATE OR REPLACE FUNCTION public.get_my_rg_settings()
RETURNS public.casino_settings LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.casino_settings WHERE user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.upsert_my_rg_settings(
  p_daily_deposit numeric, p_daily_loss numeric, p_session_minutes int, p_self_excluded_until timestamptz
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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

-- ADMIN AUDIT
CREATE OR REPLACE FUNCTION public.admin_list_audit_logs(p_event_filter text, p_limit int)
RETURNS SETOF public.audit_logs LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 500 THEN p_limit := 100; END IF;
  RETURN QUERY
    SELECT * FROM public.audit_logs
    WHERE p_event_filter IS NULL OR event_type ILIKE '%' || p_event_filter || '%'
    ORDER BY created_at DESC LIMIT p_limit;
END $$;

-- KYC
CREATE TABLE IF NOT EXISTS public.kyc_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  full_name text NOT NULL,
  date_of_birth date NOT NULL,
  country text NOT NULL,
  document_type text NOT NULL,
  document_number text NOT NULL,
  document_front_path text,
  document_back_path text,
  selfie_path text,
  status text NOT NULL DEFAULT 'pending',
  review_note text,
  reviewed_by uuid,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
ALTER TABLE public.kyc_submissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users view own kyc" ON public.kyc_submissions FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "Users insert own kyc" ON public.kyc_submissions FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND status = 'pending');
CREATE POLICY "Users update own pending kyc" ON public.kyc_submissions FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND status = 'pending')
  WITH CHECK (user_id = auth.uid() AND status = 'pending');
CREATE POLICY "Admins manage kyc" ON public.kyc_submissions FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

-- Private KYC documents bucket
INSERT INTO storage.buckets (id, name, public) VALUES ('kyc-documents','kyc-documents', false)
  ON CONFLICT (id) DO NOTHING;
CREATE POLICY "KYC owner read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'kyc-documents' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "KYC owner insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'kyc-documents' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "KYC admin read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'kyc-documents' AND public.has_role(auth.uid(),'admin'));
