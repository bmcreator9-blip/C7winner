
-- 1. Restrict admin_casino_config SELECT to authenticated only
DROP POLICY IF EXISTS "Anyone can read casino config" ON public.admin_casino_config;
CREATE POLICY "Authenticated users can read casino config"
  ON public.admin_casino_config
  FOR SELECT
  TO authenticated
  USING (true);

-- 2. Add last-admin deletion protection trigger
CREATE OR REPLACE FUNCTION public.prevent_last_admin_deletion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF OLD.role = 'admin' THEN
    IF (SELECT COUNT(*) FROM public.user_roles WHERE role = 'admin' AND id != OLD.id) = 0 THEN
      RAISE EXCEPTION 'Cannot remove the last admin';
    END IF;
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER guard_last_admin
BEFORE DELETE ON public.user_roles
FOR EACH ROW EXECUTE FUNCTION public.prevent_last_admin_deletion();

-- 3. Change default wallet balance to 0
ALTER TABLE public.wallets ALTER COLUMN balance SET DEFAULT 0;

CREATE OR REPLACE FUNCTION public.handle_new_wallet()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  INSERT INTO public.wallets (user_id, balance)
  VALUES (NEW.id, 0);
  RETURN NEW;
END;
$$;
