-- Update TRC20 hot wallet to the correct address and expose a safe public RPC
-- for authenticated users to fetch hot-wallet deposit addresses by chain.

UPDATE public.platform_wallets
SET wallet_address = 'TRqTjvKStd8brJSxbJV9CRyLgHujgcevkH',
    updated_at = now()
WHERE chain = 'TRC20' AND wallet_type = 'hot';

CREATE OR REPLACE FUNCTION public.get_platform_hot_address(p_chain text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT wallet_address
  FROM public.platform_wallets
  WHERE chain = p_chain
    AND wallet_type = 'hot'
    AND wallet_address IS NOT NULL
    AND wallet_address <> ''
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_platform_hot_address(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_platform_hot_address(text) TO authenticated;
