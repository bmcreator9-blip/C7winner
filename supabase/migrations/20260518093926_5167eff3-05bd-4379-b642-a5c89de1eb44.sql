-- Tighten crash_rounds admin SELECT to completed rounds only.
-- Admins still get full active-round insight via the existing admin RPCs.
DROP POLICY IF EXISTS "Admins can view all crash rounds" ON public.crash_rounds;
CREATE POLICY "Admins view completed crash rounds"
  ON public.crash_rounds
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role) AND status = 'completed');