
-- 1. Fix crash_rounds: Replace public RLS policy with one that hides server_seed and crash_point for non-crashed rounds
-- We can't use a view easily with Supabase client, so instead we use column-level security via RLS + a function

-- Drop the overly permissive policy
DROP POLICY IF EXISTS "Anyone can view crash rounds" ON public.crash_rounds;

-- Create a security definer function to get crash rounds safely
CREATE OR REPLACE FUNCTION public.get_crash_rounds_safe(p_limit integer DEFAULT 20)
RETURNS TABLE(
  id uuid,
  round_number integer,
  server_seed_hash text,
  status text,
  started_at timestamptz,
  crashed_at timestamptz,
  crash_point numeric,
  server_seed text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF p_limit < 1 OR p_limit > 100 THEN
    p_limit := 20;
  END IF;

  RETURN QUERY
  SELECT
    cr.id,
    cr.round_number,
    cr.server_seed_hash,
    cr.status,
    cr.started_at,
    cr.crashed_at,
    CASE WHEN cr.status = 'crashed' THEN cr.crash_point ELSE NULL END AS crash_point,
    CASE WHEN cr.status = 'crashed' THEN cr.server_seed ELSE NULL END AS server_seed,
    cr.created_at
  FROM public.crash_rounds cr
  ORDER BY cr.created_at DESC
  LIMIT p_limit;
END;
$$;

-- Add restricted RLS: authenticated users can only see crashed rounds (for verification)
CREATE POLICY "Anyone can view crashed rounds only"
  ON public.crash_rounds
  FOR SELECT
  USING (status = 'crashed');

-- Admins can see all rounds
CREATE POLICY "Admins can view all crash rounds"
  ON public.crash_rounds
  FOR SELECT
  USING (has_role(auth.uid(), 'admin'::app_role));

-- 2. Fix user_roles: Scope INSERT and DELETE policies to authenticated only
DROP POLICY IF EXISTS "Admins can insert roles" ON public.user_roles;
CREATE POLICY "Admins can insert roles"
  ON public.user_roles
  FOR INSERT
  TO authenticated
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Admins can delete roles" ON public.user_roles;
CREATE POLICY "Admins can delete roles"
  ON public.user_roles
  FOR DELETE
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role));

-- 3. Fix audit_logs: Remove permissive INSERT policy (all inserts should go through log_audit_event RPC which is SECURITY DEFINER)
DROP POLICY IF EXISTS "Authenticated users can insert audit logs" ON public.audit_logs;
