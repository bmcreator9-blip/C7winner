-- Fiat top-ups (card → casino balance)
CREATE TABLE public.fiat_topups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  stripe_session_id text UNIQUE,
  amount_usd numeric NOT NULL CHECK (amount_usd > 0),
  status text NOT NULL DEFAULT 'pending',
  credited_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_fiat_topups_session ON public.fiat_topups(stripe_session_id);
CREATE INDEX idx_fiat_topups_user_created ON public.fiat_topups(user_id, created_at DESC);

ALTER TABLE public.fiat_topups ENABLE ROW LEVEL SECURITY;

-- Users see their own
CREATE POLICY "Users view own fiat topups"
  ON public.fiat_topups FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Admins see all
CREATE POLICY "Admins view all fiat topups"
  ON public.fiat_topups FOR SELECT
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role));

-- Block all direct client writes (service role bypasses RLS)
CREATE POLICY "deny client fiat_topups insert"
  ON public.fiat_topups AS RESTRICTIVE FOR INSERT
  TO anon, authenticated
  WITH CHECK (false);

CREATE POLICY "deny client fiat_topups update"
  ON public.fiat_topups AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE POLICY "deny client fiat_topups delete"
  ON public.fiat_topups AS RESTRICTIVE FOR DELETE
  TO anon, authenticated
  USING (false);

CREATE TRIGGER fiat_topups_updated_at
  BEFORE UPDATE ON public.fiat_topups
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();