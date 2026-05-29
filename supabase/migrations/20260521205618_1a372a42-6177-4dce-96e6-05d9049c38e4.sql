
CREATE POLICY "Admins can view IP blocklist"
ON public.ip_blocklist FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can view all razorpay orders"
ON public.razorpay_orders FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'admin'));
