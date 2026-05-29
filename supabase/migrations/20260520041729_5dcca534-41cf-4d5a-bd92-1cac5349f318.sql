-- payout_requests: block all direct client writes
CREATE POLICY "Block direct client inserts on payout_requests"
ON public.payout_requests AS RESTRICTIVE
FOR INSERT TO anon, authenticated WITH CHECK (false);

CREATE POLICY "Block direct client updates on payout_requests"
ON public.payout_requests AS RESTRICTIVE
FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);

CREATE POLICY "Block direct client deletes on payout_requests"
ON public.payout_requests AS RESTRICTIVE
FOR DELETE TO anon, authenticated USING (false);