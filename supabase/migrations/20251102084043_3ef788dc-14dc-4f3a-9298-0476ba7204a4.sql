-- Add payment method type and additional fields to bank_accounts table
ALTER TABLE bank_accounts
ADD COLUMN IF NOT EXISTS method_type text NOT NULL DEFAULT 'bank_account',
ADD COLUMN IF NOT EXISTS paypal_email text,
ADD COLUMN IF NOT EXISTS wise_email text,
ADD COLUMN IF NOT EXISTS wechat_id text,
ADD COLUMN IF NOT EXISTS country_code text;

-- Add check constraint for method_type
ALTER TABLE bank_accounts
ADD CONSTRAINT valid_method_type 
CHECK (method_type IN ('bank_account', 'paypal', 'wise', 'wechat'));

-- Add more currencies
COMMENT ON COLUMN bank_accounts.currency IS 'Supports USD, EUR, GBP, AED, CNY, JPY, AUD, CAD, CHF, SGD, HKD, and more';

-- Update RLS policies to handle all payment method types
DROP POLICY IF EXISTS "Users can view their own bank accounts" ON bank_accounts;
DROP POLICY IF EXISTS "Users can create their own bank accounts" ON bank_accounts;
DROP POLICY IF EXISTS "Users can update their own bank accounts" ON bank_accounts;
DROP POLICY IF EXISTS "Users can delete their own bank accounts" ON bank_accounts;

CREATE POLICY "Users can view their own payment methods"
ON bank_accounts FOR SELECT
USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own payment methods"
ON bank_accounts FOR INSERT
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own payment methods"
ON bank_accounts FOR UPDATE
USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own payment methods"
ON bank_accounts FOR DELETE
USING (auth.uid() = user_id);