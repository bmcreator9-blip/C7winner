-- Remove direct client INSERT on transactions; only service role / SECURITY DEFINER RPCs may write
DROP POLICY IF EXISTS "Users can create their own transactions" ON public.transactions;

-- Allow admins to delete service_inquiries to honour PII retention/erasure
CREATE POLICY "Admins can delete service inquiries"
  ON public.service_inquiries
  FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));