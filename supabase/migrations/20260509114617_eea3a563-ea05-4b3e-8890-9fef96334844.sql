INSERT INTO public.admin_pin_credentials (id, pin_hash, updated_at)
VALUES ('default', crypt('2255', gen_salt('bf', 10)), now())
ON CONFLICT (id) DO UPDATE
SET pin_hash = EXCLUDED.pin_hash,
    updated_at = now();