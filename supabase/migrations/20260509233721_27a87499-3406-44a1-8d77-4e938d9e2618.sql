-- 1) trading_positions: drop now-dead permissive client policies (deny-all restrictive already covers it)
DROP POLICY IF EXISTS "Users can create their own positions" ON public.trading_positions;
DROP POLICY IF EXISTS "Users can delete their own positions" ON public.trading_positions;

-- 2) wallets: deny client INSERT/DELETE (UPDATE remains admin-only via existing policy)
DROP POLICY IF EXISTS "deny client wallets insert" ON public.wallets;
CREATE POLICY "deny client wallets insert" ON public.wallets
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "deny client wallets delete" ON public.wallets;
CREATE POLICY "deny client wallets delete" ON public.wallets
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- 3) casino_wallets: full deny on client mutations
DROP POLICY IF EXISTS "deny client casino_wallets insert" ON public.casino_wallets;
CREATE POLICY "deny client casino_wallets insert" ON public.casino_wallets
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "deny client casino_wallets update" ON public.casino_wallets;
CREATE POLICY "deny client casino_wallets update" ON public.casino_wallets
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "deny client casino_wallets delete" ON public.casino_wallets;
CREATE POLICY "deny client casino_wallets delete" ON public.casino_wallets
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- 4) casino_transactions: ledger is append-only via service role
DROP POLICY IF EXISTS "deny client casino_transactions insert" ON public.casino_transactions;
CREATE POLICY "deny client casino_transactions insert" ON public.casino_transactions
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "deny client casino_transactions update" ON public.casino_transactions;
CREATE POLICY "deny client casino_transactions update" ON public.casino_transactions
  AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "deny client casino_transactions delete" ON public.casino_transactions;
CREATE POLICY "deny client casino_transactions delete" ON public.casino_transactions
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- 5) transactions: deny client INSERT/DELETE (admin UPDATE preserved via existing permissive policy)
DROP POLICY IF EXISTS "deny client transactions insert" ON public.transactions;
CREATE POLICY "deny client transactions insert" ON public.transactions
  AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "deny client transactions delete" ON public.transactions;
CREATE POLICY "deny client transactions delete" ON public.transactions
  AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (false);

-- 6) Idempotency: prevent crediting the same on-chain tx twice
CREATE UNIQUE INDEX IF NOT EXISTS uq_crypto_deposits_tx_hash
  ON public.crypto_deposits (tx_hash) WHERE tx_hash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_crypto_withdrawals_tx_hash
  ON public.crypto_withdrawals (tx_hash) WHERE tx_hash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_deposit_monitors_tx_hash
  ON public.deposit_monitors (tx_hash) WHERE tx_hash IS NOT NULL;