DROP POLICY IF EXISTS "Users can only access own realtime channels" ON realtime.messages;
CREATE POLICY "Users can only access own realtime channels"
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.topic() LIKE (auth.uid()::text || ':%')
    OR realtime.topic() = 'public:jackpots'
  );