ALTER TABLE public.fiat_topups
  ADD COLUMN IF NOT EXISTS pack_id text,
  ADD COLUMN IF NOT EXISTS bonus_percent numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bonus_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bonus_credited_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'stripe';

CREATE INDEX IF NOT EXISTS idx_fiat_topups_pack ON public.fiat_topups(pack_id);