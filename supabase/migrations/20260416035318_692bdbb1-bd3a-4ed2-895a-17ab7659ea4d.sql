
CREATE TABLE public.phone_otp_codes (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  phone TEXT NOT NULL,
  code TEXT NOT NULL,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  verified BOOLEAN NOT NULL DEFAULT false,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.phone_otp_codes ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_phone_otp_codes_phone ON public.phone_otp_codes (phone, created_at DESC);

-- Allow public insert (unauthenticated users requesting OTP)
CREATE POLICY "Anyone can request OTP" ON public.phone_otp_codes
  FOR INSERT WITH CHECK (true);

-- No direct select/update from client — handled via edge functions
CREATE POLICY "Service role only for read/update" ON public.phone_otp_codes
  FOR SELECT USING (false);

CREATE POLICY "Service role only for update" ON public.phone_otp_codes
  FOR UPDATE USING (false);
