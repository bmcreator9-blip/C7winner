-- Create bulk KYC status update function
CREATE OR REPLACE FUNCTION public.bulk_set_kyc_status(
  submission_ids uuid[],
  new_status text
)
RETURNS TABLE(updated_count int)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  admin_uid uuid := auth.uid();
  cnt int;
BEGIN
  -- Check authentication
  IF admin_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Validate status
  IF new_status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;

  -- Check admin role using existing has_role function
  IF NOT public.has_role(admin_uid, 'admin'::app_role) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  -- Bulk update submissions
  UPDATE public.kyc_submissions
  SET status = new_status,
      reviewed_at = now()
  WHERE id = ANY(submission_ids);

  GET DIAGNOSTICS cnt = ROW_COUNT;

  -- Log to audit_logs using existing schema
  INSERT INTO public.audit_logs(user_id, event_type, event_details)
  VALUES (
    admin_uid,
    CASE WHEN new_status = 'approved' THEN 'kyc_bulk_approve' ELSE 'kyc_bulk_reject' END,
    jsonb_build_object('submission_ids', submission_ids, 'count', cnt)
  );

  RETURN QUERY SELECT cnt;
END;
$$;

-- Grant execute permission to authenticated users
GRANT EXECUTE ON FUNCTION public.bulk_set_kyc_status(uuid[], text) TO authenticated;