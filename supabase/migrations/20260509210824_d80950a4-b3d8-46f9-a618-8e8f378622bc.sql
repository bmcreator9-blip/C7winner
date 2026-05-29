ALTER TABLE public.user_deposit_addresses ADD COLUMN IF NOT EXISTS derivation_index BIGINT;
CREATE UNIQUE INDEX IF NOT EXISTS user_deposit_addresses_chain_address_uniq ON public.user_deposit_addresses(chain, address);
CREATE UNIQUE INDEX IF NOT EXISTS user_deposit_addresses_user_chain_uniq ON public.user_deposit_addresses(user_id, chain);