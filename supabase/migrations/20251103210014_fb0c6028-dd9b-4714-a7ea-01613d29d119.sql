-- Fix rate_limits RLS policies to prevent user manipulation
-- Drop the overly permissive policy that allows users to manage their own rate limits
DROP POLICY IF EXISTS "Users can manage their own rate limits" ON public.rate_limits;

-- Keep the SELECT policy for transparency
-- Users can still view their rate limit status

-- Add a restrictive policy for INSERT/UPDATE/DELETE that only allows service role
-- This ensures rate limit modifications can only happen through the check_rate_limit function
CREATE POLICY "Service role can manage rate limits" ON public.rate_limits
FOR ALL 
USING (false)
WITH CHECK (false);