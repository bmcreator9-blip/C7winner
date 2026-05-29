
-- Fix: recreate treasury_summary view with SECURITY INVOKER (default)
DROP VIEW IF EXISTS public.treasury_summary;

CREATE VIEW public.treasury_summary WITH (security_invoker = true) AS
SELECT
  COALESCE((SELECT SUM(balance) FROM public.platform_wallets WHERE wallet_type = 'hot'), 0) AS total_hot,
  COALESCE((SELECT SUM(balance) FROM public.platform_wallets WHERE wallet_type = 'cold'), 0) AS total_cold,
  COALESCE((SELECT SUM(balance) FROM public.platform_wallets), 0) AS total_platform_funds,
  COALESCE((SELECT SUM(balance) FROM public.casino_wallets), 0) AS total_user_balances,
  COALESCE((SELECT SUM(amount) FROM public.crypto_withdrawals WHERE status = 'pending'), 0) AS pending_withdrawals,
  COALESCE((SELECT SUM(balance) FROM public.platform_wallets), 0) 
    - COALESCE((SELECT SUM(balance) FROM public.casino_wallets), 0)
    - COALESCE((SELECT SUM(amount) FROM public.crypto_withdrawals WHERE status = 'pending'), 0) AS available_profit;
