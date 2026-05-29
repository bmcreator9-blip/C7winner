#!/usr/bin/env bash
# 02-restore.sh — Restore dumps into NEW project.
# Safe to re-run: schema uses CREATE OR REPLACE where possible; data uses INSERT.
set -euo pipefail

: "${NEW_DIRECT_URL:?source .env.migration first}"

echo "==> Sanity: NEW project must be EMPTY of casino tables."
EXISTING=$(psql "$NEW_DIRECT_URL" -tAc \
  "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='casino_wallets';")
if [ "$EXISTING" != "0" ]; then
  echo "❌ NEW DB already has casino_wallets. Drop public schema first or abort."
  echo "   To reset NEW (DESTRUCTIVE):"
  echo "   psql \"\$NEW_DIRECT_URL\" -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'"
  exit 1
fi

echo "==> [1/4] Restore public schema..."
psql "$NEW_DIRECT_URL" -v ON_ERROR_STOP=1 -f dumps/latest-schema.sql

echo "==> [2/4] Restore public data..."
psql "$NEW_DIRECT_URL" -v ON_ERROR_STOP=0 -f dumps/latest-data.sql

echo "==> [3/4] Restore auth users (passwords work only if JWT secret matches)..."
psql "$NEW_DIRECT_URL" -v ON_ERROR_STOP=0 -f dumps/latest-auth.sql

echo "==> [4/4] Restore storage bucket metadata..."
psql "$NEW_DIRECT_URL" -v ON_ERROR_STOP=0 -f dumps/latest-storage.sql

echo "==> Re-attach realtime publication..."
psql "$NEW_DIRECT_URL" -v ON_ERROR_STOP=0 <<'SQL'
-- Drop and recreate publication to match OLD state
DROP PUBLICATION IF EXISTS supabase_realtime;
CREATE PUBLICATION supabase_realtime;
-- Add tables that need realtime (mirror of OLD project)
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'notifications',
    'casino_game_history',
    'jackpot_pools',
    'jackpot_winners',
    'telegram_channel_broadcasts',
    'admin_live_events'
  ]) LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', t);
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'skip %: %', t, SQLERRM;
    END;
  END LOOP;
END $$;
SQL

echo "✅ Restore complete. Verify row counts:"
psql "$NEW_DIRECT_URL" -c "
  SELECT 'casino_wallets' tbl, count(*) FROM casino_wallets
  UNION ALL SELECT 'casino_transactions', count(*) FROM casino_transactions
  UNION ALL SELECT 'profiles', count(*) FROM profiles
  UNION ALL SELECT 'auth.users', count(*) FROM auth.users;
"
