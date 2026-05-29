ALTER TABLE public.admin_casino_config
  ADD COLUMN IF NOT EXISTS did_api_key text,
  ADD COLUMN IF NOT EXISTS did_presenter_id text DEFAULT 'amy-Aq6OmGZnMt',
  ADD COLUMN IF NOT EXISTS did_voice_id text DEFAULT 'en-US-JennyNeural',
  ADD COLUMN IF NOT EXISTS ai_coach_enabled boolean NOT NULL DEFAULT false;