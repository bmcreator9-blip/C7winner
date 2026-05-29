-- Extend realtime.messages SELECT policy to allow postgres_changes topics for
-- notifications and chat_messages. Per-row visibility is still gated by RLS on
-- the underlying public tables, so users only receive rows they can SELECT.
DROP POLICY IF EXISTS "Authenticated can read own and public realtime" ON realtime.messages;
DROP POLICY IF EXISTS "Users can only access own realtime channels" ON realtime.messages;

CREATE POLICY "Realtime topic access scoped to user"
ON realtime.messages
FOR SELECT
TO authenticated
USING (
  realtime.topic() LIKE (auth.uid()::text || ':%')
  OR realtime.topic() = 'public:jackpots'
  OR realtime.topic() IN (
    'realtime:public:notifications',
    'realtime:public:chat_messages',
    'public:notifications',
    'public:chat_messages'
  )
);
