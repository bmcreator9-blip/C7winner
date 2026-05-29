# C7 Casinos — Full Migration Bundle

Move everything from the current Lovable-managed Supabase project
(`bmtjibrqehallcnjhjlf`) to your own Supabase project
(`smcwrriaraptzjhqdktg`, region `ap-southeast-1`).

**All scripts run on YOUR local machine** — not the Lovable sandbox.
You need: `psql`, `pg_dump`, `supabase` CLI, `node` 20+, `bun` (optional), `curl`.

---

## 0. Pre-flight (15 min)

1. Install Supabase CLI: `brew install supabase/tap/supabase`
2. Get DB passwords:
   - **OLD** (source): Supabase dashboard for `bmtjibrqehallcnjhjlf` → Settings → Database → Reset password → copy
   - **NEW** (target): Same for `smcwrriaraptzjhqdktg`
3. Get a **Personal Access Token** (PAT): https://supabase.com/dashboard/account/tokens — needed for `supabase functions deploy`.
4. Copy `.env.migration.example` → `.env.migration` and fill in passwords + PAT.
5. Enable **Maintenance mode** in admin UI (blocks deposits/bets/withdrawals).
6. Wait for in-flight withdrawals to settle (check Admin → Withdrawals queue is empty).

---

## 1. Run order (≈2 hours)

```bash
cd migration
source .env.migration

# Step 1 — Dump everything from OLD (≈10 min)
bash 01-dump.sh

# Step 2 — Restore to NEW (≈15 min)
bash 02-restore.sh

# Step 3 — Migrate storage objects (≈10–30 min depending on KYC volume)
node 03-storage-migrate.mjs

# Step 4 — Deploy all edge functions to NEW (≈20 min)
bash 04-deploy-functions.sh

# Step 5 — Manually add secrets in NEW project dashboard
#          Follow: 05-secrets-checklist.md

# Step 6 — Recreate cron jobs
psql "$NEW_DIRECT_URL" -f 06-cron-jobs.sql

# Step 7 — Reconfigure webhooks at each provider
#          Follow: 07-webhooks-checklist.md

# Step 8 — Update frontend .env (see 08-frontend-cutover.md)
# Step 9 — Smoke test (see 09-smoke-test.md)
# Step 10 — Disable Maintenance mode
```

---

## Rollback (if Step 9 fails)

1. Revert frontend `.env` to OLD anon key + URL.
2. Re-point webhooks back to OLD project URLs.
3. Re-enable cron jobs on OLD if disabled.
   (OLD project is untouched — restore is non-destructive to source.)

---

## What does NOT migrate automatically

- **Auth JWT secret** — passwords work only if you also copy `auth.jwt_secret` from OLD → NEW (Settings → API → JWT Settings). Otherwise users must password-reset (Google OAuth users unaffected).
- **Vault secrets** (`supabase_vault`) — re-add manually in NEW dashboard.
- **Realtime publication** — auto-handled in `02-restore.sh`.
- **Storage bucket policies** — included in pg_dump, but verify post-restore.
- **Provider webhook URLs** — you must update each provider dashboard (Stripe, Razorpay, CCAvenue, PayPal, Telegram, OAuth).
