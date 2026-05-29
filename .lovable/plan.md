# Phases 4 → 5 → Final — Full Decoupling Sequence

Three checkpointed phases. Each ends with a verifiable state before the next begins. Nothing destructive runs without approval at each checkpoint.

---

## Phase 4 — Email Decoupling (Resend Direct)

**Goal:** Remove `@lovable.dev/email-js` and `@lovable.dev/webhooks-js` from the active path. Keep the pgmq queue, DLQ, suppression list, and unsubscribe flow intact.

### 4.1 Add Resend secret + shared helper
- Request `RESEND_API_KEY` via `secrets--add_secret`.
- Create `supabase/functions/_shared/email.ts` exposing:
  - `sendEmail({ to, from, subject, html, text, headers, tags })` → direct `https://api.resend.com/emails` POST with retry (2x on 429/5xx, AbortController 15s timeout).
  - `verifyWebhook(req, secret)` → HMAC-SHA256 verification matching current Lovable header shape, so suppression webhook still works.
  - `EMAIL_USE_LEGACY_GATEWAY` flag (default `false`) — when `true`, falls back through Lovable gateway for 7-day rollback.

### 4.2 Migrate `process-email-queue`
- Replace the Lovable Email API send call inside the dispatcher with `sendEmail()` from `_shared/email.ts`.
- Preserve: pgmq read/delete, 429 backoff using Resend's `retry-after`, DLQ after 5 attempts, append-only `email_send_log` rows.
- Keep batch size / send delay knobs in `email_send_state` untouched.

### 4.3 Migrate `auth-email-hook`
- Drop `@lovable.dev/webhooks-js` + `@lovable.dev/email-js` imports.
- Replace webhook signature verification with native `_shared/email.ts#verifyWebhook` (HMAC over `${timestamp}.${body}` using `LOVABLE_AUTH_HOOK_SECRET` — new dedicated secret, requested if absent).
- Continue to render React Email templates and enqueue to `auth_emails` pgmq queue (no change to template files).

### 4.4 Migrate `handle-email-suppression`
- Replace `@lovable.dev/webhooks-js` verification with native HMAC verify keyed off a new `RESEND_WEBHOOK_SECRET`.
- Map Resend event types (`email.bounced`, `email.complained`, `email.unsubscribed`) into the existing suppression schema.
- Provide a one-liner for the user to register the webhook in Resend dashboard pointing at this function.

### 4.5 `send-transactional-email`
- Confirm it already enqueues to pgmq (no direct send) — if so, no code change; otherwise route through `_shared/email.ts`.

### 4.6 Verification checkpoint
- Deploy `auth-email-hook`, `process-email-queue`, `handle-email-suppression`, `send-transactional-email`.
- Send one test via `admin-test-email` → confirm appears in `email_send_log` as `sent` and lands in inbox.
- **STOP for user confirmation before Phase 5.**

---

## Phase 5 — Hosting Prep (Cloudflare / Vercel ready)

**Goal:** Produce a Vite build that runs on any static host with SPA fallback. No code-behavior changes.

### 5.1 Vite + env audit
- Verify `vite.config.ts` has no `lovable-tagger` references (already removed Phase 1) and `base: '/'`.
- Replace any remaining `import.meta.env.VITE_SUPABASE_*` assumptions with documented `.env.production` template.
- Add `public/_redirects` (Cloudflare/Netlify) and `vercel.json` SPA rewrites — both safe no-ops on Lovable hosting.

### 5.2 Asset + PWA sanity
- Confirm `public/manifest.json`, `robots.txt`, `sitemap.xml` reference `creator74.com` (not `lovable.app`).
- Confirm service worker (if any) caches by hash, not by Lovable-injected paths.

### 5.3 Build verification
- Run `bun run build` locally in sandbox; ensure no `lovable.dev` / `lovable-tagger` strings remain in `dist/`.
- Produce `DEPLOY.md` with Cloudflare Pages + Vercel step-by-step (build cmd, output dir, env vars, custom domain DNS).

### 5.4 Verification checkpoint
- Show diff of new hosting files + `DEPLOY.md`.
- **STOP for user confirmation before Final phase.**

---

## Final — Remove Rollback Flags + LOVABLE_API_KEY

**Goal:** After 7-day rollback windows have elapsed (or user opts in early), delete all Lovable gateway code paths.

### F.1 Delete legacy gateway branches
- `_shared/ai.ts`: remove `AI_USE_LEGACY_GATEWAY` branch.
- `_shared/telegram.ts`: remove `TELEGRAM_USE_LEGACY_GATEWAY` branch + `TELEGRAM_WEBHOOK_SECRET_SOURCE=api_key` fallback.
- `_shared/email.ts`: remove `EMAIL_USE_LEGACY_GATEWAY` branch.

### F.2 Purge `LOVABLE_API_KEY`
- Grep all `supabase/functions/**` for `LOVABLE_API_KEY`; remove every reference.
- Update `admin-onboarding-check` to stop reporting it.
- Leave the secret in the project (Lovable platform may auto-recreate); document that it is no longer read by app code.

### F.3 Final smoke + memory update
- Redeploy all touched functions.
- Run end-to-end: signup email, transactional email, Telegram broadcast, payment-agent chat → all green without `LOVABLE_API_KEY`.
- Update `mem://index.md` Core line to reflect "Lovable-runtime-free" state.

---

## Technical notes

- **No DB migrations needed** — all email/queue/DLQ tables already exist.
- **No frontend changes** — all work is in `supabase/functions/**` + 2 hosting config files.
- **Secrets requested**: `RESEND_API_KEY`, `LOVABLE_AUTH_HOOK_SECRET`, `RESEND_WEBHOOK_SECRET`. All requested via `secrets--add_secret` at the start of Phase 4.
- **DNS**: Resend requires verifying `notify.creator74.com` (or chosen subdomain) with their DKIM/SPF records. User must add records at registrar — instructions provided at Phase 4 start.
- **Rollback**: each gateway flag stays in place for 7 days after Phase 4 deploy. Setting any `*_USE_LEGACY_GATEWAY=true` reverts that subsystem instantly.

Approve to begin Phase 4.