
ALTER TABLE public.platform_wallets
  ADD COLUMN IF NOT EXISTS onchain_balance numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS onchain_native_balance numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS onchain_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS onchain_sync_error text,
  ADD COLUMN IF NOT EXISTS sync_mode text NOT NULL DEFAULT 'manual';

DO $$ BEGIN
  ALTER TABLE public.platform_wallets
    ADD CONSTRAINT platform_wallets_sync_mode_check
    CHECK (sync_mode IN ('manual','observe','auto'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Seed observed columns from current balance so UI has a starting value
UPDATE public.platform_wallets
SET onchain_balance = balance,
    onchain_native_balance = native_balance,
    onchain_synced_at = last_synced_at
WHERE onchain_synced_at IS NULL;

-- Default modes: cold = manual (never overwrite), hot = observe (read-only mirror)
UPDATE public.platform_wallets SET sync_mode = 'manual' WHERE wallet_type = 'cold';
UPDATE public.platform_wallets SET sync_mode = 'observe' WHERE wallet_type = 'hot';
