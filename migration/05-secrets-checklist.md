# 05 — Secrets Checklist

Add each secret in the **NEW** project dashboard:
**https://supabase.com/dashboard/project/smcwrriaraptzjhqdktg/settings/functions**

Copy each value from your OLD project secrets (you already have them) **or** generate fresh
ones where marked 🔄 (rotate-on-migrate is best practice for production credentials).

## Crypto / On-chain (copy as-is)
- [ ] `ALCHEMY_BSC_RPC`
- [ ] `ALCHEMY_BTC_RPC`
- [ ] `ALCHEMY_ETH_RPC`
- [ ] `TRONGRID_API_KEY`
- [ ] `HD_WALLET_MASTER_SEED` ⚠️ **DO NOT regenerate** — would orphan every user's deposit address
- [ ] `PLATFORM_TRON_PRIVATE_KEY` ⚠️ controls hot wallet — same key
- [ ] `PLATFORM_WALLET_PRIVATE_KEY`
- [ ] `PLATFORM_WALLET_ENCRYPTION_KEY` ⚠️ must match — else encrypted DB rows can't decrypt

## Payment providers (copy as-is)
- [ ] `RAZORPAY_KEY_ID`
- [ ] `RAZORPAY_KEY_SECRET`
- [ ] `RAZORPAY_WEBHOOK_SECRET`
- [ ] `PAYPAL_CLIENT_ID`
- [ ] `PAYPAL_SECRET`
- [ ] `PAYPAL_MODE`
- [ ] `PAYPAL_WEBHOOK_ID`
- [ ] `CCAVENUE_MERCHANT_ID`
- [ ] `CCAVENUE_ACCESS_CODE`
- [ ] `CCAVENUE_ENCRYPTION_KEY`
- [ ] Add Stripe live keys: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (new project = new webhook secret 🔄)

## AI providers (copy as-is)
- [ ] `OPENAI_API_KEY`
- [ ] `ANTHROPIC_API_KEY`
- [ ] `GEMINI_API_KEY` (if used by `_shared/ai.ts`)

## Telegram (copy as-is — bot token belongs to you)
- [ ] `TELEGRAM_BOT_TOKEN`
- [ ] `TELEGRAM_ADMIN_CHAT_ID`
- ⛔ `TELEGRAM_API_KEY` was a Lovable-gateway proxy key — **no longer needed** after Phase 1–3 decoupling

## SMS / OTP
- [ ] `TWILIO_ACCOUNT_SID`
- [ ] `TWILIO_AUTH_TOKEN`
- [ ] `TWILIO_API_KEY`
- [ ] `TWILIO_PHONE_NUMBER`
- [ ] `TWILIO_VERIFY_SERVICE_SID`

## Email
- [ ] `RESEND_API_KEY`
- [ ] `OTP_FROM_EMAIL` (e.g. `no-reply@creator74.com`)
- [ ] `AUTH_HOOK_SECRET` 🔄 — generate fresh (`openssl rand -base64 48`), then paste into NEW dashboard → Auth → Hooks → Send Email → Standard Webhook

## Internal / app
- [ ] `CRON_SECRET` 🔄 generate fresh: `openssl rand -hex 32`
- [ ] `INTERNAL_DEPOSIT_TOKEN` 🔄 generate fresh: `openssl rand -hex 32`
- [ ] `ATTESTATION_SIGNING_KEY` ⚠️ keep same — Merkle attestations chain across rows
- [ ] `ADMIN_PIN_PEPPER` (if present in older code paths)

## ⛔ Do NOT carry over (Lovable-only)
- `LOVABLE_API_KEY` — gone after decoupling
- `anonkey`, `service_role` — NEW project has its own
- `PAYMENTS_SANDBOX_WEBHOOK_SECRET`, `STRIPE_SANDBOX_API_KEY` — sandbox only
- `GOOGLE_SEARCH_CONSOLE_API_KEY` — connector-managed

---

## After adding secrets
Re-deploy any function that reads a freshly-generated secret:
```bash
supabase functions deploy --project-ref $NEW_PROJECT_REF auth-email-hook process-email-queue
```
