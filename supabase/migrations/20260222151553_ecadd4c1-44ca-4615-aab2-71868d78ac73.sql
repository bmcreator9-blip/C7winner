
-- Drop KYC related
DROP FUNCTION IF EXISTS public.bulk_set_kyc_status(uuid[], text);
DROP TABLE IF EXISTS public.kyc_submissions CASCADE;

-- Drop Telegram related
DROP TABLE IF EXISTS public.telegram_link_codes CASCADE;

-- Remove telegram columns from profiles
ALTER TABLE public.profiles 
  DROP COLUMN IF EXISTS telegram_chat_id,
  DROP COLUMN IF EXISTS telegram_username,
  DROP COLUMN IF EXISTS telegram_linked_at,
  DROP COLUMN IF EXISTS telegram_notifications_enabled;

-- Drop P2P related
DROP TABLE IF EXISTS public.p2p_ads CASCADE;

-- Drop KYC storage bucket
DELETE FROM storage.objects WHERE bucket_id = 'kyc-documents';
DELETE FROM storage.buckets WHERE id = 'kyc-documents';
