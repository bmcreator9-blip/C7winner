UPDATE auth.users
SET encrypted_password = crypt('DTX@2255', gen_salt('bf')),
    updated_at = now()
WHERE email = 'info@creator74.com';