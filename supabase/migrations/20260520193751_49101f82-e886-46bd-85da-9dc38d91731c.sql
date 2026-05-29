
-- Tighten RLS on payment_gateway_keys: add explicit RESTRICTIVE SELECT
-- so non-admins can never read API secrets even if a misconfiguration
-- adds another permissive policy.
DROP POLICY IF EXISTS "Restrict payment_gateway_keys SELECT to admins" ON public.payment_gateway_keys;
CREATE POLICY "Restrict payment_gateway_keys SELECT to admins"
  ON public.payment_gateway_keys
  AS RESTRICTIVE
  FOR SELECT
  TO anon, authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

-- geo_settings currently has admin ALL but no SELECT — add admin-only SELECT
-- so the access pattern is explicit and a future permissive SELECT can't
-- accidentally expose enforcement gaps.
DROP POLICY IF EXISTS "Admins can view geo_settings" ON public.geo_settings;
CREATE POLICY "Admins can view geo_settings"
  ON public.geo_settings
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));
