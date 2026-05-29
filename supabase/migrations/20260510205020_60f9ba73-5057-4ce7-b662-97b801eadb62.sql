-- 1. Restrict crash_rounds SELECT: only completed rounds visible to authenticated users; admins see all
CREATE POLICY "Authenticated can view completed crash rounds"
ON public.crash_rounds
FOR SELECT
TO authenticated
USING (status = 'completed');

CREATE POLICY "Admins can view all crash rounds"
ON public.crash_rounds
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'::app_role));

-- 2. Drop dead permissive INSERT policy on wallet_withdrawals (overridden by restrictive deny policy)
DROP POLICY IF EXISTS "Users can create own withdrawals" ON public.wallet_withdrawals;

-- 3. Set fixed search_path on functions missing it
ALTER FUNCTION public.gen_tx_code() SET search_path = public;
ALTER FUNCTION public.enqueue_email(text, jsonb) SET search_path = public;
ALTER FUNCTION public.delete_email(text, bigint) SET search_path = public;
ALTER FUNCTION public.read_email_batch(text, integer, integer) SET search_path = public;
ALTER FUNCTION public.move_to_dlq(text, text, bigint, jsonb) SET search_path = public;