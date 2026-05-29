-- Fix: Restrict service_inquiries SELECT to admins only
DROP POLICY IF EXISTS "Authenticated users can view all inquiries" ON public.service_inquiries;

CREATE POLICY "Admins can view all inquiries"
ON public.service_inquiries
FOR SELECT
USING (public.has_role(auth.uid(), 'admin'::app_role));
