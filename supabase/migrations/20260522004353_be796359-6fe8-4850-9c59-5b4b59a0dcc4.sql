CREATE UNIQUE INDEX IF NOT EXISTS casino_transactions_reference_type_uniq
  ON public.casino_transactions (reference_id, type)
  WHERE reference_id IS NOT NULL;