
-- Add account_status and kyc_status to profiles
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS kyc_status text NOT NULL DEFAULT 'pending';

-- Add platform settings to admin_casino_config
ALTER TABLE public.admin_casino_config ADD COLUMN IF NOT EXISTS platform_wallet_address text DEFAULT '';
ALTER TABLE public.admin_casino_config ADD COLUMN IF NOT EXISTS maintenance_mode boolean NOT NULL DEFAULT false;
ALTER TABLE public.admin_casino_config ADD COLUMN IF NOT EXISTS min_deposit numeric NOT NULL DEFAULT 10;
ALTER TABLE public.admin_casino_config ADD COLUMN IF NOT EXISTS max_deposit numeric NOT NULL DEFAULT 100000;
