CREATE TABLE IF NOT EXISTS public.deposit_scan_state (
  chain text PRIMARY KEY,
  last_scanned_block bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.deposit_scan_state ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read scan state"
  ON public.deposit_scan_state FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "deny all client writes scan state"
  ON public.deposit_scan_state AS RESTRICTIVE FOR ALL
  TO anon, authenticated
  USING (false) WITH CHECK (false);