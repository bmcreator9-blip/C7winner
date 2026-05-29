-- Enable realtime for transactions table
ALTER PUBLICATION supabase_realtime ADD TABLE public.transactions;

-- Enable realtime for kyc_submissions table
ALTER PUBLICATION supabase_realtime ADD TABLE public.kyc_submissions;

-- Enable realtime for profiles table (for user signups)
ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;