# DEPLOY.md — Hosting Migration Guide

This app is a **pure Vite + React SPA** with a Supabase backend.
It can be deployed to any static host. Below are step-by-step guides for
Cloudflare Pages and Vercel — the two recommended targets.

The backend (Supabase Edge Functions, Postgres, Auth, Realtime, Storage,
Cron) is **independent of the hosting provider** and stays exactly where
it is. Hosting migration only affects the **frontend** delivery.

---

## Prerequisites

- Node 20+ / Bun installed locally
- Git repo cloned
- Custom domain (DNS access required)
- Supabase project ref + anon key (already in `.env`)

---

## Required Environment Variables

Production now points to the **NEW** Supabase project (`smcwrriaraptzjhqdktg`).
The OLD project (`bmtjibrqehallcnjhjlf`) remains live so the Lovable in-editor
preview keeps functioning as a read-only staging clone.

```
VITE_SUPABASE_URL=https://smcwrriaraptzjhqdktg.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<NEW project anon key — see .env.production.example>
VITE_SUPABASE_PROJECT_ID=smcwrriaraptzjhqdktg
```

These are **publishable** keys — safe to expose in client bundle.
All sensitive operations go through Edge Functions which use service-role
internally.

---

## Option A — Cloudflare Pages

### 1. Connect repo
- Dashboard → Workers & Pages → Create → Pages → Connect to Git
- Select the repo, pick `main` (or your prod branch)

### 2. Build settings
| Setting | Value |
|---|---|
| Framework preset | None |
| Build command | `bun install && bun run build` |
| Build output directory | `dist` |
| Root directory | `/` |
| Node version | `20` |

### 3. Environment variables
Add the three `VITE_*` variables from above under **Settings → Environment variables → Production** (and Preview).

### 4. SPA fallback
Already handled by `public/_redirects` (`/*  /index.html  200`).

### 5. Custom domain
- Pages project → Custom domains → Set up custom domain → `creator74.com`
- Cloudflare auto-creates the CNAME if domain is on Cloudflare DNS
- For external DNS: add `CNAME @ <project>.pages.dev` and `CNAME www <project>.pages.dev`

### 6. Verify
- Visit `https://creator74.com/dtx` — should load casino lobby
- Hard-refresh `/dtx/games/aviator` — must NOT 404 (SPA fallback)
- DevTools → Network → all API calls hit `smcwrriaraptzjhqdktg.supabase.co`

---

## Option B — Vercel

### 1. Import project
- Dashboard → Add New → Project → Import Git Repository

### 2. Build settings
Vercel will auto-detect from `vercel.json`:
- Build command: `bun run build`
- Output directory: `dist`
- Install command: `bun install`

### 3. Environment variables
Add the three `VITE_*` variables under **Settings → Environment Variables → Production**.

### 4. SPA fallback + asset caching
Already configured in `vercel.json` (rewrite all paths → `/index.html`, immutable cache on `/assets/*`).

### 5. Custom domain
- Project → Settings → Domains → Add `creator74.com`
- Vercel shows the required A / CNAME records — paste into your DNS provider
- TLS auto-provisioned (~1 min)

### 6. Verify
Same checks as Cloudflare above.

---

## DNS Cutover (Zero-Downtime)

1. Deploy to the new host on a preview URL first (e.g. `c7casinos.pages.dev`).
2. Smoke-test login, deposit flow, place a small bet — confirm all Edge Functions resolve.
3. Lower TTL on existing A/CNAME records to 60s, wait propagation.
4. Switch `creator74.com` DNS to the new host.
5. Monitor `creator74.com` for 1 hour. Roll back DNS if errors spike.
6. After 24h stable, raise TTL back to 3600s.

---

## What stays on Supabase (unchanged)

- All Edge Functions: `https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/*`
- Auth: Supabase Auth (Google OAuth + email/password)
- Database, Realtime, Storage, Cron — all untouched
- All secrets — must be re-added to the NEW project (see `migration/05-secrets-checklist.md`)

---

## Rollback

Frontend rollback = repoint DNS back to previous host (or Lovable).
**No backend rollback needed** — same Supabase project serves both.

---

## Post-Migration Checklist

- [ ] Smoke test: signup, deposit, bet, withdraw on production domain
- [ ] Confirm CSP / CORS — Edge Functions return `Access-Control-Allow-Origin: *`
- [ ] Telegram bot webhook still resolves (no change needed — webhook hits Supabase, not frontend)
- [ ] Cron jobs still firing (Supabase managed)
- [ ] Realtime subscriptions reconnect from new origin
- [ ] PWA install prompt works (`public/manifest.json` references absolute paths)
- [ ] Update `mem://index.md` to record new hosting provider
