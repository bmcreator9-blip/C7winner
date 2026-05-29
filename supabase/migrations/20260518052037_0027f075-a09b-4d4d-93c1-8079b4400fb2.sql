CREATE OR REPLACE FUNCTION public.admin_list_cron_jobs()
RETURNS TABLE(jobname text, schedule text, active boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, cron
AS $$
BEGIN
  IF NOT has_role(auth.uid(), 'admin'::app_role) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN QUERY SELECT j.jobname::text, j.schedule::text, j.active FROM cron.job j;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_list_cron_jobs() FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_list_cron_jobs() TO authenticated;