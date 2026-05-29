CREATE POLICY "Users can view own wallet snapshots"
ON public.wallet_balance_snapshot_daily
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);