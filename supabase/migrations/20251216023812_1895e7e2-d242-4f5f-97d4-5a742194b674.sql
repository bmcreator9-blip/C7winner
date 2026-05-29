-- Add telegram linking columns to profiles
ALTER TABLE public.profiles
ADD COLUMN telegram_chat_id text,
ADD COLUMN telegram_username text,
ADD COLUMN telegram_linked_at timestamp with time zone,
ADD COLUMN telegram_notifications_enabled boolean DEFAULT true;

-- Create telegram linking codes table for secure linking process
CREATE TABLE public.telegram_link_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  code text NOT NULL UNIQUE,
  created_at timestamp with time zone DEFAULT now(),
  expires_at timestamp with time zone NOT NULL,
  used_at timestamp with time zone
);

-- Enable RLS
ALTER TABLE public.telegram_link_codes ENABLE ROW LEVEL SECURITY;

-- Users can view their own link codes
CREATE POLICY "Users can view their own link codes"
ON public.telegram_link_codes
FOR SELECT
USING (auth.uid() = user_id);

-- Users can create their own link codes
CREATE POLICY "Users can create their own link codes"
ON public.telegram_link_codes
FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- Users can delete their own link codes
CREATE POLICY "Users can delete their own link codes"
ON public.telegram_link_codes
FOR DELETE
USING (auth.uid() = user_id);

-- Create index for code lookups
CREATE INDEX idx_telegram_link_codes_code ON public.telegram_link_codes(code);
CREATE INDEX idx_telegram_link_codes_user_id ON public.telegram_link_codes(user_id);