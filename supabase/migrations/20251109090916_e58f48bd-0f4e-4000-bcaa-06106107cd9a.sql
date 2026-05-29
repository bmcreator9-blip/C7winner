-- Add forex and payment method columns to bank_accounts table
ALTER TABLE public.bank_accounts
ADD COLUMN IF NOT EXISTS western_union_mtcn text,
ADD COLUMN IF NOT EXISTS moneygram_ref text,
ADD COLUMN IF NOT EXISTS skrill_email text,
ADD COLUMN IF NOT EXISTS neteller_email text,
ADD COLUMN IF NOT EXISTS perfect_money_account text,
ADD COLUMN IF NOT EXISTS forex_broker_account text,
ADD COLUMN IF NOT EXISTS forex_broker_name text;

COMMENT ON COLUMN public.bank_accounts.western_union_mtcn IS 'Western Union Money Transfer Control Number';
COMMENT ON COLUMN public.bank_accounts.moneygram_ref IS 'MoneyGram reference number';
COMMENT ON COLUMN public.bank_accounts.skrill_email IS 'Skrill account email';
COMMENT ON COLUMN public.bank_accounts.neteller_email IS 'Neteller account email';
COMMENT ON COLUMN public.bank_accounts.perfect_money_account IS 'Perfect Money account ID';
COMMENT ON COLUMN public.bank_accounts.forex_broker_account IS 'Forex broker account number';
COMMENT ON COLUMN public.bank_accounts.forex_broker_name IS 'Forex broker name/platform';