CREATE TABLE IF NOT EXISTS public.sweep_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL,
  mode text NOT NULL CHECK (mode IN ('scan','execute')),
  chains text[] NOT NULL,
  min_usdt numeric NOT NULL DEFAULT 1,
  total_addresses int NOT NULL DEFAULT 0,
  total_with_balance int NOT NULL DEFAULT 0,
  total_usdt_found numeric NOT NULL DEFAULT 0,
  total_usdt_swept numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'completed',
  error text,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sweep_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.sweep_runs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  chain text NOT NULL,
  address text NOT NULL,
  usdt_balance numeric NOT NULL DEFAULT 0,
  action text NOT NULL,
  tx_hash text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sweep_runs_created ON public.sweep_runs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sweep_attempts_run ON public.sweep_attempts(run_id);
CREATE INDEX IF NOT EXISTS idx_sweep_attempts_user ON public.sweep_attempts(user_id);

ALTER TABLE public.sweep_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sweep_attempts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins view sweep runs" ON public.sweep_runs
  FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins view sweep attempts" ON public.sweep_attempts
  FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Block client writes sweep runs ins" ON public.sweep_runs AS RESTRICTIVE
  FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "Block client writes sweep runs upd" ON public.sweep_runs AS RESTRICTIVE
  FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "Block client writes sweep runs del" ON public.sweep_runs AS RESTRICTIVE
  FOR DELETE TO anon, authenticated USING (false);

CREATE POLICY "Block client writes sweep attempts ins" ON public.sweep_attempts AS RESTRICTIVE
  FOR INSERT TO anon, authenticated WITH CHECK (false);
CREATE POLICY "Block client writes sweep attempts upd" ON public.sweep_attempts AS RESTRICTIVE
  FOR UPDATE TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "Block client writes sweep attempts del" ON public.sweep_attempts AS RESTRICTIVE
  FOR DELETE TO anon, authenticated USING (false);