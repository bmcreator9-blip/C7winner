
-- 1. jvc_pools: restrict SELECT to admins only
DROP POLICY IF EXISTS "Anyone can view active pools" ON public.jvc_pools;
CREATE POLICY "Admins can view pools"
ON public.jvc_pools FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

-- 2. Remove sensitive financial tables from realtime publication
ALTER PUBLICATION supabase_realtime DROP TABLE public.casino_transactions;
ALTER PUBLICATION supabase_realtime DROP TABLE public.crypto_withdrawals;
ALTER PUBLICATION supabase_realtime DROP TABLE public.crypto_deposits;
