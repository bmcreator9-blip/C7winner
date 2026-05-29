-- Add database constraints for KYC input validation
-- This enforces validation at the database level to prevent bypass attacks

-- Add length constraints on full_name
ALTER TABLE kyc_submissions
ADD CONSTRAINT valid_full_name 
  CHECK (length(full_name) >= 2 AND length(full_name) <= 100);

-- Add length constraints on document_number
ALTER TABLE kyc_submissions
ADD CONSTRAINT valid_document_number
  CHECK (length(document_number) >= 5 AND length(document_number) <= 50);

-- Add enum constraint on document_type
ALTER TABLE kyc_submissions
ADD CONSTRAINT valid_document_type
  CHECK (document_type IN ('passport', 'national_id', 'drivers_license'));

-- Add comment explaining security purpose
COMMENT ON CONSTRAINT valid_full_name ON kyc_submissions IS 
  'Security: Prevents excessively long or short names from bypassing client validation';

COMMENT ON CONSTRAINT valid_document_number ON kyc_submissions IS 
  'Security: Enforces document number format and length at database level';

COMMENT ON CONSTRAINT valid_document_type ON kyc_submissions IS 
  'Security: Restricts document types to valid enum values';