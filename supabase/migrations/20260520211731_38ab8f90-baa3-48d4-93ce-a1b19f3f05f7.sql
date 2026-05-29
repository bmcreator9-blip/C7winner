
-- 1) Explicit deny INSERT on audit_logs for anon/authenticated (defense-in-depth)
CREATE POLICY "Deny direct inserts on audit_logs"
ON public.audit_logs
AS RESTRICTIVE
FOR INSERT
TO anon, authenticated
WITH CHECK (false);

-- 2) Allow authenticated users to read minimal geo-block info so the geo-gate works
CREATE POLICY "Authenticated can read geo block status"
ON public.geo_settings
FOR SELECT
TO authenticated, anon
USING (true);
