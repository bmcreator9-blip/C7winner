
-- 1) Extend handle_new_user to also create casino wallet (idempotent inserts)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', '')
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.casino_wallets (user_id, currency, balance)
  VALUES (NEW.id, 'USDT', 0)
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

-- 2) Make user-role insert idempotent
CREATE OR REPLACE FUNCTION public.handle_new_user_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'user')
  ON CONFLICT (user_id, role) DO NOTHING;
  RETURN NEW;
END;
$$;

-- 3) Triggers on auth.users (drop+create for idempotency)
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

DROP TRIGGER IF EXISTS on_auth_user_created_role ON auth.users;
CREATE TRIGGER on_auth_user_created_role
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_role();

DROP TRIGGER IF EXISTS on_auth_user_created_referral ON auth.users;
CREATE TRIGGER on_auth_user_created_referral
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_referral();

-- 4) Backfill missing casino wallets for existing profiles
INSERT INTO public.casino_wallets (user_id, currency, balance)
SELECT p.id, 'USDT', 0
FROM public.profiles p
LEFT JOIN public.casino_wallets w
  ON w.user_id = p.id AND w.currency = 'USDT'
WHERE w.id IS NULL;

-- 5) Backfill default user role for any profile without one
INSERT INTO public.user_roles (user_id, role)
SELECT p.id, 'user'::app_role
FROM public.profiles p
LEFT JOIN public.user_roles ur ON ur.user_id = p.id AND ur.role = 'user'
WHERE ur.id IS NULL
ON CONFLICT (user_id, role) DO NOTHING;
