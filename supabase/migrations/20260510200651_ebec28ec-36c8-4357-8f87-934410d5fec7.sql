ALTER TABLE public.platform_wallet_keys
  ADD COLUMN IF NOT EXISTS chain text NOT NULL DEFAULT 'EVM';

CREATE UNIQUE INDEX IF NOT EXISTS platform_wallet_keys_chain_uniq
  ON public.platform_wallet_keys(chain);

ALTER TABLE public.admin_casino_config
  ADD COLUMN IF NOT EXISTS platform_tron_address text DEFAULT '';