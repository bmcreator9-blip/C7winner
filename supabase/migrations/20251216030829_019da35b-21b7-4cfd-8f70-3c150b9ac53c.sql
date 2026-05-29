-- Allow admins to view all transactions
CREATE POLICY "Admins can view all transactions" 
ON public.transactions 
FOR SELECT 
USING (public.has_role(auth.uid(), 'admin'));

-- Allow admins to update transactions
CREATE POLICY "Admins can update transactions" 
ON public.transactions 
FOR UPDATE 
USING (public.has_role(auth.uid(), 'admin'));

-- Allow admins to update portfolios (for processing withdrawals)
CREATE POLICY "Admins can update portfolios" 
ON public.portfolios 
FOR UPDATE 
USING (public.has_role(auth.uid(), 'admin'));