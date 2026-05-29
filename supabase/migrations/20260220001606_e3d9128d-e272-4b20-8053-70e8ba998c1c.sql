-- Fix 1: Set search_path on update_updated_at_column
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$;

-- Fix 2: Replace overly permissive service_inquiries INSERT policy
-- Anyone can still submit, but we add basic validation constraints
DROP POLICY IF EXISTS "Anyone can submit service inquiries" ON public.service_inquiries;

CREATE POLICY "Anyone can submit service inquiries"
ON public.service_inquiries
FOR INSERT
WITH CHECK (
  -- Require non-empty fields
  length(name) > 0 AND length(name) <= 500
  AND length(email) > 0 AND length(email) <= 500
  AND length(message) > 0 AND length(message) <= 5000
  AND length(service_id) > 0 AND length(service_id) <= 200
);