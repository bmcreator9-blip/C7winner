
CREATE TABLE IF NOT EXISTS public.telegram_delivery_log (
  id bigserial PRIMARY KEY,
  chat_id text,
  method text NOT NULL,
  ok boolean NOT NULL,
  status int,
  attempt int NOT NULL DEFAULT 1,
  transport text NOT NULL,
  source text,
  error text,
  latency_ms int,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tg_delivery_created ON public.telegram_delivery_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tg_delivery_failed ON public.telegram_delivery_log(created_at DESC) WHERE ok = false;
ALTER TABLE public.telegram_delivery_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admins read tg delivery log" ON public.telegram_delivery_log;
CREATE POLICY "admins read tg delivery log" ON public.telegram_delivery_log
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE TABLE IF NOT EXISTS public.telegram_dead_letter (
  id bigserial PRIMARY KEY,
  chat_id text,
  method text NOT NULL,
  payload jsonb NOT NULL,
  source text,
  last_error text,
  attempts int NOT NULL DEFAULT 0,
  last_status int,
  created_at timestamptz NOT NULL DEFAULT now(),
  replayed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_tg_dl_unreplayed ON public.telegram_dead_letter(created_at DESC) WHERE replayed_at IS NULL;
ALTER TABLE public.telegram_dead_letter ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admins read tg dead letter" ON public.telegram_dead_letter;
CREATE POLICY "admins read tg dead letter" ON public.telegram_dead_letter
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "admins update tg dead letter" ON public.telegram_dead_letter;
CREATE POLICY "admins update tg dead letter" ON public.telegram_dead_letter
  FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));
