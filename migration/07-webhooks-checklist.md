# 07 — Webhook Re-Targeting Checklist

Every external provider that posts to your edge functions must be
re-pointed from the OLD URL to the NEW URL.

**Find/replace pattern:**
- OLD: `https://bmtjibrqehallcnjhjlf.supabase.co/functions/v1/...`
- NEW: `https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/...`

| Provider | Where to update | NEW URL |
|---|---|---|
| **Stripe** | Dashboard → Developers → Webhooks → edit endpoint | `.../stripe-webhook` — also copy the **new signing secret** and update `STRIPE_WEBHOOK_SECRET` |
| **Razorpay** | Dashboard → Settings → Webhooks | `.../razorpay-webhook` — secret stays the same since you control it |
| **CCAvenue** | Merchant panel → Integration → Response URL | `.../ccavenue-callback` |
| **PayPal** | Dashboard → My Apps → app → Webhooks → edit | `.../paypal-webhook` — paste new `PAYPAL_WEBHOOK_ID` returned by PayPal into NEW secrets |
| **Telegram bot** | Run once after deploying webhook fn: `curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook?url=https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/telegram-webhook&secret_token=$TELEGRAM_WEBHOOK_SECRET"` | — |
| **Google OAuth** | Google Cloud Console → APIs & Services → Credentials → OAuth Client → Authorized redirect URIs | Add `https://smcwrriaraptzjhqdktg.supabase.co/auth/v1/callback` (keep OLD until cutover, then remove) |
| **Supabase Auth Email Hook** | NEW dashboard → Auth → Hooks → Send Email | URL: `.../auth-email-hook`, Secret: matches `AUTH_HOOK_SECRET` |
| **Alchemy / TronGrid** | No webhooks — outbound pull only | — |

## Verification curls

```bash
# Stripe — send a test event from dashboard, then:
supabase functions logs stripe-webhook --project-ref $NEW_PROJECT_REF | tail

# Telegram — confirm webhook target:
curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/getWebhookInfo" | jq
```
