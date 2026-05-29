-- Live chat messages table
CREATE TABLE public.chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  username TEXT NOT NULL,
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_chat_messages_created_at ON public.chat_messages(created_at DESC);

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

-- Anyone authenticated can read recent chat
CREATE POLICY "Authenticated read chat" ON public.chat_messages
  FOR SELECT TO authenticated USING (true);

-- Authenticated users can post their own messages
CREATE POLICY "Users post own chat" ON public.chat_messages
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- No updates/deletes from clients (admins only)
CREATE POLICY "Admins manage chat" ON public.chat_messages
  FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

-- Per-user rate limit: max 10 messages per minute
CREATE OR REPLACE FUNCTION public.check_chat_rate_limit()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count int;
BEGIN
  SELECT COUNT(*) INTO v_count FROM public.chat_messages
   WHERE user_id = NEW.user_id AND created_at > now() - interval '1 minute';
  IF v_count >= 10 THEN
    RAISE EXCEPTION 'Rate limit: max 10 messages per minute';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_chat_rate_limit
  BEFORE INSERT ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.check_chat_rate_limit();

-- Enable realtime for chat
ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
ALTER TABLE public.chat_messages REPLICA IDENTITY FULL;