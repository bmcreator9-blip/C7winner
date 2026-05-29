-- Fix Critical Security Issue #1: Tighten Profiles Table RLS
-- Drop overly permissive policies
DROP POLICY IF EXISTS "Users can view their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;

-- Create stricter policies with explicit role targeting
CREATE POLICY "Users can view their own profile" 
ON public.profiles 
FOR SELECT 
TO authenticated
USING (auth.uid() = id);

CREATE POLICY "Users can insert their own profile" 
ON public.profiles 
FOR INSERT 
TO authenticated
WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update their own profile" 
ON public.profiles 
FOR UPDATE 
TO authenticated
USING (auth.uid() = id);

-- Fix Critical Security Issue #2: Add Admin-Only KYC Review Policy
CREATE POLICY "Admins can review all KYC submissions" 
ON public.kyc_submissions 
FOR SELECT 
TO authenticated
USING (public.has_role(auth.uid(), 'admin'::app_role));

-- Fix High Priority Issue: Remove User Access to Audit Logs
DROP POLICY IF EXISTS "Users can view their own audit logs" ON public.audit_logs;

-- Ensure admins retain full access to audit logs
CREATE POLICY "Admins have full audit log access" 
ON public.audit_logs 
FOR ALL
TO authenticated
USING (public.has_role(auth.uid(), 'admin'::app_role));