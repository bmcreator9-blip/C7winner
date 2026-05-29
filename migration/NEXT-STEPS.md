# Migration runbook — bmtjibrqehallcnjhjlf → smcwrriaraptzjhqdktg

Path chosen: **B (no auth dump — users will reset passwords)**.

Dumps already captured in `migration/dumps/`:
- `latest-schema.sql` (385K) — public schema only, portable (no owners/grants)
- `latest-data.sql` (2.3M) — public data, INSERT statements, `--disable-triggers` for FK cycles
- `latest-storage.sql` (1.2K) — `storage.buckets` + `storage.objects` rows

---

## You do (one-time setup)

1. Create `migration/.env.migration` (DO NOT commit):
   ```bash
   OLD_URL=https://bmtjibrqehallcnjhjlf.supabase.co
   OLD_SERVICE_ROLE_KEY=eyJ...   # old project service role
   NEW_URL=https://smcwrriaraptzjhqdktg.supabase.co
   NEW_SERVICE_ROLE_KEY=sb_secret_...  # new project service role
   NEW_DIRECT_URL=postgresql://postgres.smcwrriaraptzjhqdktg:[PASSWORD]@aws-1-eu-west-1.pooler.supabase.com:5432/postgres
   ```
   Direct URL: new project → Database → Connection string → URI (session mode, port 5432).

2. Verify the new project DB is empty:
   ```bash
   source migration/.env.migration
   psql "$NEW_DIRECT_URL" -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';"
   ```
   Expect `0`. If not: `psql "$NEW_DIRECT_URL" -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'`

---

## Step 1 — Restore schema + data (~1 min)

```bash
cd migration
source .env.migration
psql "$NEW_DIRECT_URL" -v ON_ERROR_STOP=1 -f dumps/latest-schema.sql
psql "$NEW_DIRECT_URL" -v ON_ERROR_STOP=0 -f dumps/latest-data.sql
psql "$NEW_DIRECT_URL" -v ON_ERROR_STOP=0 -f dumps/latest-storage.sql
```

Expected: schema clean; data may show a few warnings on rows referencing `auth.users` ids that don't exist yet — that's fine (FKs to auth.users are recreated when users re-register or via the next step).

## Step 2 — Skip auth dump (Option B)

After cutover, send "password reset" emails to all active users from the new project Auth dashboard. Until they reset, they cannot log in. Existing data rows reference their old `user_id` UUIDs — preserve those by creating users with the **same UUID** if you want continuity. Two sub-options:

- **2a (recommended) — Recreate users with same UUID via admin API**, then send reset:
  ```bash
  node migration/recreate-users.mjs   # script created below
  ```
- **2b — Wipe user-scoped data** and let users re-onboard fresh.

I'll generate `recreate-users.mjs` on request once you've added the env file.

## Step 3 — Copy storage files (~minutes, depends on size)

```bash
cd migration
node 03-storage-migrate.mjs
```

## Step 4 — Deploy edge functions to new project

```bash
supabase link --project-ref smcwrriaraptzjhqdktg
./04-deploy-functions.sh   # deploys all functions in supabase/functions/
```

## Step 5 — Re-add all secrets

Walk through `05-secrets-checklist.md` in the new project's Edge Function secrets UI. Critical ones:
- `PLATFORM_WALLET_ENCRYPTION_KEY` (MUST match old, otherwise hot wallet decryption breaks)
- `PLATFORM_TRON_PRIVATE_KEY`, `PLATFORM_ETH_PRIVATE_KEY`
- `RESEND_API_KEY`, `OTP_FROM_EMAIL`, `EMAIL_FROM_OVERRIDE`
- `TELEGRAM_BOT_TOKEN` (then re-register webhook against new project URL)
- `STRIPE_SECRET_KEY`, `RAZORPAY_*`, `CCAVENUE_*`, `PAYPAL_*`
- `ALCHEMY_*`, `TRONGRID_API_KEY`
- `CRON_SECRET`, `ADMIN_PIN_*`, `AUTH_HOOK_SECRET`

## Step 6 — Re-register cron jobs

```bash
psql "$NEW_DIRECT_URL" -v ON_ERROR_STOP=0 -f 06-cron-jobs.sql
```

(Edit URLs inside that file first to point at `smcwrriaraptzjhqdktg.supabase.co`.)

## Step 7 — Re-point webhooks

Follow `07-webhooks-checklist.md`: Stripe, Razorpay, Resend, CCAvenue, Telegram bot. Update each provider dashboard with new edge function URLs.

## Step 8 — Frontend cutover

Per `08-frontend-cutover.md`: update `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in your Cloudflare/Vercel project, redeploy, then flip DNS for `creator74.com`.

## Step 9 — Smoke test

Execute `09-smoke-test.md` end-to-end: signup, deposit, bet, withdraw, admin PIN, jackpot realtime.

---

## Blast radius / rollback

- Old project stays running and untouched throughout. If anything breaks, flip DNS back — old project is the source of truth until DNS cutover.
- Wallet keys, encryption key, and signing keys MUST be re-secret-set on the new project before any deposit flow goes live there.
- Do NOT delete the old project for 7+ days post-cutover.
