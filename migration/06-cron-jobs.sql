-- 06-cron-jobs.sql — Recreate all pg_cron jobs in NEW project.
--
-- Before running:
--   1. Replace :new_url and :new_anon_key tokens with NEW project values
--      (or use psql -v new_url=... -v new_anon_key=... -f 06-cron-jobs.sql)
--   2. Create a Vault secret named 'service_role_key' in NEW project:
--        select vault.create_secret('eyJ...service_role JWT...', 'service_role_key');
--      Cron jobs that hit privileged edge fns read this via vault.decrypted_secrets.

-- Make sure extensions are present
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Drop any existing duplicates first (idempotent re-run)
DO $$
DECLARE j text;
BEGIN
  FOR j IN SELECT jobname FROM cron.job WHERE jobname IN (
    'daily-process-pending-transactions','daily-check-kyc-status',
    'daily-update-staking-rewards','process-email-queue',
    'settle-trading-every-minute','sync-sports-fixtures-30m',
    'settle-sports-fixtures-15m','cron-scan-deposits-2min',
    'treasury-balances-5m','rpc_self_test_every_5m',
    'anomaly-watchdog-every-1m','attest-daily-0005',
    'phase-a-reconcile-15min','reconcile-active-1min',
    'channel-broadcast-engine-min'
  ) LOOP
    PERFORM cron.unschedule(j);
  END LOOP;
END $$;

-- Helper: build authorized POST body using vault service role
-- All edge-function hits use the service_role JWT from vault.

-- Daily 01:00 — process pending transactions
SELECT cron.schedule('daily-process-pending-transactions', '0 1 * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/scheduled-tasks',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{"task_type":"process_pending_transactions"}'::jsonb
  );
$cmd$);

-- Daily 02:00 — KYC status check
SELECT cron.schedule('daily-check-kyc-status', '0 2 * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/scheduled-tasks',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{"task_type":"check_kyc_status"}'::jsonb
  );
$cmd$);

-- Daily 03:00 — staking rewards
SELECT cron.schedule('daily-update-staking-rewards', '0 3 * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/scheduled-tasks',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{"task_type":"update_staking_rewards"}'::jsonb
  );
$cmd$);

-- Every 5s — email queue drain
SELECT cron.schedule('process-email-queue', '5 seconds', $cmd$
  SELECT CASE
    WHEN (SELECT retry_after_until FROM public.email_send_state WHERE id=1) > now() THEN NULL
    WHEN EXISTS(SELECT 1 FROM pgmq.q_auth_emails LIMIT 1)
      OR EXISTS(SELECT 1 FROM pgmq.q_transactional_emails LIMIT 1)
    THEN net.http_post(
      url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/process-email-queue',
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
      ),
      body := '{}'::jsonb
    )
    ELSE NULL
  END;
$cmd$);

-- Every minute — trading settle
SELECT cron.schedule('settle-trading-every-minute', '* * * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/settle-trading',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{}'::jsonb
  );
$cmd$);

-- Every 30 min — sports fixture sync
SELECT cron.schedule('sync-sports-fixtures-30m', '*/30 * * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/sync-sports-fixtures',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{}'::jsonb
  );
$cmd$);

-- Every 15 min — sports settle
SELECT cron.schedule('settle-sports-fixtures-15m', '*/15 * * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/settle-sports-fixtures',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{}'::jsonb
  );
$cmd$);

-- Every 2 min — TRC-20 deposit scanner
SELECT cron.schedule('cron-scan-deposits-2min', '*/2 * * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/cron-scan-deposits',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := jsonb_build_object('ts', now())
  );
$cmd$);

-- Every 5 min — treasury balances
SELECT cron.schedule('treasury-balances-5m', '*/5 * * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/treasury-balances',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{}'::jsonb
  );
$cmd$);

-- Every 5 min — RPC self-test
SELECT cron.schedule('rpc_self_test_every_5m', '*/5 * * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/rpc-self-test',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{}'::jsonb
  );
$cmd$);

-- Every 1 min — anomaly watchdog
SELECT cron.schedule('anomaly-watchdog-every-1m', '* * * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/anomaly-watchdog',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{}'::jsonb
  );
$cmd$);

-- Daily 00:05 — Merkle attestation
SELECT cron.schedule('attest-daily-0005', '5 0 * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/attest-daily',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{}'::jsonb
  );
$cmd$);

-- Every 15 min — Phase-A reconciliation
SELECT cron.schedule('phase-a-reconcile-15min', '*/15 * * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/reconcile-runner',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{"mode":"full"}'::jsonb
  );
$cmd$);

-- Every 1 min — active wallet reconcile
SELECT cron.schedule('reconcile-active-1min', '* * * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/reconcile-runner',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{"mode":"active"}'::jsonb
  );
$cmd$);

-- Every 1 min — Telegram channel broadcast engine
SELECT cron.schedule('channel-broadcast-engine-min', '* * * * *', $cmd$
  SELECT net.http_post(
    url := 'https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/channel-broadcast-engine',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='service_role_key')
    ),
    body := '{}'::jsonb
  );
$cmd$);

-- Verify
SELECT jobname, schedule FROM cron.job ORDER BY jobid;
