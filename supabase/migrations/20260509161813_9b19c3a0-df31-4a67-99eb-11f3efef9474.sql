-- Notifications system
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NULL,                       -- NULL = broadcast to all
  title text NOT NULL,
  body text NOT NULL,
  level text NOT NULL DEFAULT 'info',      -- info | success | warn | error
  link text NULL,
  created_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_level_check CHECK (level IN ('info','success','warn','error')),
  CONSTRAINT notifications_title_len CHECK (char_length(title) BETWEEN 1 AND 200),
  CONSTRAINT notifications_body_len  CHECK (char_length(body)  BETWEEN 1 AND 2000)
);

CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON public.notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_broadcast_created_idx
  ON public.notifications (created_at DESC) WHERE user_id IS NULL;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Read: own notifications + broadcasts; admins see everything
CREATE POLICY "Users read own and broadcast notifications"
  ON public.notifications FOR SELECT
  TO authenticated
  USING (user_id IS NULL OR user_id = auth.uid() OR public.has_role(auth.uid(),'admin'));

-- Block all client INSERT/UPDATE/DELETE — only the SECURITY DEFINER RPC may write
CREATE POLICY "Block client insert on notifications"
  ON public.notifications AS RESTRICTIVE FOR INSERT
  TO anon, authenticated WITH CHECK (false);
CREATE POLICY "Block client update on notifications"
  ON public.notifications AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "Block client delete on notifications"
  ON public.notifications AS RESTRICTIVE FOR DELETE
  TO anon, authenticated USING (false);

-- Per-user read tracking
CREATE TABLE IF NOT EXISTS public.notification_reads (
  user_id uuid NOT NULL,
  notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, notification_id)
);

ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own notification reads"
  ON public.notification_reads FOR SELECT
  TO authenticated USING (user_id = auth.uid());

CREATE POLICY "Users mark own notifications read"
  ON public.notification_reads FOR INSERT
  TO authenticated WITH CHECK (user_id = auth.uid());

-- Broadcast / send RPC (admin only)
CREATE OR REPLACE FUNCTION public.broadcast_notification(
  p_title text,
  p_body text,
  p_level text DEFAULT 'info',
  p_link text DEFAULT NULL,
  p_target_user_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_level NOT IN ('info','success','warn','error') THEN
    RAISE EXCEPTION 'Invalid level';
  END IF;
  INSERT INTO public.notifications(user_id, title, body, level, link, created_by)
  VALUES (p_target_user_id, p_title, p_body, p_level, p_link, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.broadcast_notification(text,text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.broadcast_notification(text,text,text,text,uuid) TO authenticated;

-- Mark single notification read (and idempotent)
CREATE OR REPLACE FUNCTION public.mark_notification_read(p_notification_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  INSERT INTO public.notification_reads(user_id, notification_id)
  VALUES (auth.uid(), p_notification_id)
  ON CONFLICT DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_notification_read(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(uuid) TO authenticated;

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;