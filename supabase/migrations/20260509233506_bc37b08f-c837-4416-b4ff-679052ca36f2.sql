-- 1) trading_positions: block client INSERT and DELETE (UPDATE already restricted to TP/SL via trigger)
DROP POLICY IF EXISTS "deny client trading_positions insert" ON public.trading_positions;
CREATE POLICY "deny client trading_positions insert" ON public.trading_positions
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);

DROP POLICY IF EXISTS "deny client trading_positions delete" ON public.trading_positions;
CREATE POLICY "deny client trading_positions delete" ON public.trading_positions
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- 2) jvc_investments: block client INSERT
DROP POLICY IF EXISTS "deny client jvc_investments insert" ON public.jvc_investments;
CREATE POLICY "deny client jvc_investments insert" ON public.jvc_investments
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);

-- 3) crypto_deposits: block client INSERT
DROP POLICY IF EXISTS "deny client crypto_deposits insert" ON public.crypto_deposits;
CREATE POLICY "deny client crypto_deposits insert" ON public.crypto_deposits
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);

-- 4) stakes: block all client mutations
DROP POLICY IF EXISTS "deny client stakes insert" ON public.stakes;
CREATE POLICY "deny client stakes insert" ON public.stakes
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);

DROP POLICY IF EXISTS "deny client stakes update" ON public.stakes;
CREATE POLICY "deny client stakes update" ON public.stakes
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny client stakes delete" ON public.stakes;
CREATE POLICY "deny client stakes delete" ON public.stakes
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- 5) portfolios: block all client mutations (swaps go via atomic_portfolio_swap RPC)
DROP POLICY IF EXISTS "deny client portfolios insert" ON public.portfolios;
CREATE POLICY "deny client portfolios insert" ON public.portfolios
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);

DROP POLICY IF EXISTS "deny client portfolios update" ON public.portfolios;
CREATE POLICY "deny client portfolios update" ON public.portfolios
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny client portfolios delete" ON public.portfolios;
CREATE POLICY "deny client portfolios delete" ON public.portfolios
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);