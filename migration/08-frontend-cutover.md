# 08 — Frontend Cutover

The Lovable-managed `.env` is auto-generated and **cannot** be edited from inside
the Lovable editor. So the cutover happens **after you export the repo to GitHub
and host yourself** (Cloudflare Pages / Vercel — see top-level `DEPLOY.md`).

## In your self-hosted env (Cloudflare Pages / Vercel)

Set these three variables to the **NEW** project:

```
VITE_SUPABASE_URL=https://smcwrriaraptzjhqdktg.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<NEW project anon key>
VITE_SUPABASE_PROJECT_ID=smcwrriaraptzjhqdktg
```

Redeploy. The SPA will start talking to the NEW backend on next page load.

## Hard-coded URL audit

A few files reference the OLD URL explicitly (mostly docs/comments).
Update before pushing to your repo:

```bash
rg -l "bmtjibrqehallcnjhjlf" --hidden -g '!node_modules' -g '!dumps' -g '!.git'
```

You'll find references in:
- `DEPLOY.md` (docs only — update text)
- `.env.development` (if present)
- `mcp-server/index.mjs` (if it pinned the URL)
- Some edge-fn comments (safe to leave; they read `Deno.env.get("SUPABASE_URL")` at runtime)

**Do NOT** edit `src/integrations/supabase/client.ts` — it reads from `import.meta.env`.

## Lovable preview (optional)

If you want the in-Lovable preview to ALSO hit the NEW project, you'd need to
disable Lovable Cloud on this project (Connectors → Lovable Cloud → Disable).
That cannot be undone. Recommended: leave Lovable preview pointed at OLD as a
read-only staging clone, and use your self-hosted creator74.com for production.
