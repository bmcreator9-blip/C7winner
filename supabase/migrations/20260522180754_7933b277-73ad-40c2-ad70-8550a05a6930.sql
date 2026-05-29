-- Helper to upsert vault secrets (service-role only via RPC)
CREATE OR REPLACE FUNCTION public.upsert_vault_secret(p_name text, p_value text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_id uuid;
BEGIN
  SELECT id INTO v_id FROM vault.secrets WHERE name = p_name;
  IF v_id IS NULL THEN
    PERFORM vault.create_secret(p_value, p_name, 'managed by app');
  ELSE
    PERFORM vault.update_secret(v_id, p_value, p_name, 'managed by app');
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_vault_secret(text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_vault_secret(text, text) TO service_role;

-- Re-schedule the 4 hardened cron jobs to send Authorization: Bearer <CRON_SECRET>
DO $$
DECLARE
  v_jobid bigint;
BEGIN
  -- anomaly-watchdog (every 1m)
  SELECT jobid INTO v_jobid FROM cron.job WHERE jobname = 'anomaly-watchdog-every-1m';
  IF v_jobid IS NOT NULL THEN PERFORM cron.unschedule(v_jobid); END IF;
  PERFORM cron.schedule(
    'anomaly-watchdog-every-1m',
    '* * * * *',
    $cmd$
      SELECT net.http_post(
        url := 'https://bmtjibrqehallcnjhjlf.supabase.co/functions/v1/anomaly-watchdog',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'CRON_SECRET' LIMIT 1)
        ),
        body := '{}'::jsonb
      );
    $cmd$
  );

  -- attest-daily (00:05 daily)
  SELECT jobid INTO v_jobid FROM cron.job WHERE jobname = 'attest-daily-0005';
  IF v_jobid IS NOT NULL THEN PERFORM cron.unschedule(v_jobid); END IF;
  PERFORM cron.schedule(
    'attest-daily-0005',
    '5 0 * * *',
    $cmd$
      SELECT net.http_post(
        url := 'https://bmtjibrqehallcnjhjlf.supabase.co/functions/v1/attest-daily',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'CRON_SECRET' LIMIT 1)
        ),
        body := '{}'::jsonb
      );
    $cmd$
  );

  -- reconcile-runner (every 15m)
  SELECT jobid INTO v_jobid FROM cron.job WHERE jobname = 'phase-a-reconcile-15min';
  IF v_jobid IS NOT NULL THEN PERFORM cron.unschedule(v_jobid); END IF;
  PERFORM cron.schedule(
    'phase-a-reconcile-15min',
    '*/15 * * * *',
    $cmd$
      SELECT net.http_post(
        url := 'https://bmtjibrqehallcnjhjlf.supabase.co/functions/v1/reconcile-runner',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'CRON_SECRET' LIMIT 1)
        ),
        body := jsonb_build_object('triggered_at', now())
      );
    $cmd$
  );

  -- reconcile-active (every 1m)
  SELECT jobid INTO v_jobid FROM cron.job WHERE jobname = 'reconcile-active-1min';
  IF v_jobid IS NOT NULL THEN PERFORM cron.unschedule(v_jobid); END IF;
  PERFORM cron.schedule(
    'reconcile-active-1min',
    '* * * * *',
    $cmd$
      SELECT net.http_post(
        url := 'https://bmtjibrqehallcnjhjlf.supabase.co/functions/v1/reconcile-active',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'CRON_SECRET' LIMIT 1)
        ),
        body := '{}'::jsonb
      );
    $cmd$
  );
END $$;