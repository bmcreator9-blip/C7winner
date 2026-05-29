-- Add 'atm_iban_deposit' to the method_type check constraint
ALTER TABLE public.bank_accounts 
DROP CONSTRAINT IF EXISTS bank_accounts_method_type_check;

ALTER TABLE public.bank_accounts 
ADD CONSTRAINT bank_accounts_method_type_check 
CHECK (method_type IN ('bank_account', 'paypal', 'wise', 'wechat', 'cash_deposit', 'machine_deposit', 'atm_iban_deposit'));