
-- Bonus campaigns table
CREATE TABLE public.bonus_campaigns (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  amount numeric NOT NULL DEFAULT 0,
  wagering_req numeric NOT NULL DEFAULT 1,
  expiry timestamp with time zone,
  max_users integer NOT NULL DEFAULT 100,
  is_active boolean NOT NULL DEFAULT true,
  claimed_count integer NOT NULL DEFAULT 0,
  total_given numeric NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.bonus_campaigns ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage bonus campaigns"
  ON public.bonus_campaigns FOR ALL
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

-- Geo settings table
CREATE TABLE public.geo_settings (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  country_code text NOT NULL UNIQUE,
  country_name text NOT NULL,
  is_blocked boolean NOT NULL DEFAULT false,
  currency text NOT NULL DEFAULT 'USD',
  language text NOT NULL DEFAULT 'EN',
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.geo_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage geo settings"
  ON public.geo_settings FOR ALL
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));
