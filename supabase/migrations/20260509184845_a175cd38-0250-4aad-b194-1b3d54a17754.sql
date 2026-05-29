
CREATE OR REPLACE FUNCTION public.nextval_user_wallet_index()
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT nextval('public.user_wallet_index_seq');
$$;

REVOKE ALL ON FUNCTION public.nextval_user_wallet_index() FROM public, anon, authenticated;
