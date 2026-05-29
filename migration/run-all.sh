#!/usr/bin/env bash
# run-all.sh — End-to-end migration runner: bmtjibrqehallcnjhjlf -> smcwrriaraptzjhqdktg
# Usage:
#   export NEW_DIRECT_URL='postgresql://postgres:PWD@db.smcwrriaraptzjhqdktg.supabase.co:5432/postgres'
#   export OLD_URL='https://bmtjibrqehallcnjhjlf.supabase.co'
#   export OLD_SERVICE_ROLE_KEY='...'
#   export NEW_SERVICE_ROLE_KEY='...'
#   ./run-all.sh                 # runs all steps with prompts
#   ./run-all.sh --yes           # no prompts (CI mode)
#   ./run-all.sh --from 3        # start at step N
set -euo pipefail

cd "$(dirname "$0")"

# ---------- args ----------
ASSUME_YES=0
START_AT=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --yes|-y) ASSUME_YES=1; shift ;;
    --from)   START_AT="$2"; shift 2 ;;
    -h|--help)
      grep '^#' "$0" | sed 's/^# \{0,1\}//' ; exit 0 ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
  esac
done

# ---------- colors ----------
if [[ -t 1 ]]; then
  C_RST=$'\033[0m'; C_DIM=$'\033[2m'
  C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_HDR=$'\033[1;36m'
else
  C_RST=''; C_DIM=''; C_OK=''; C_WARN=''; C_ERR=''; C_HDR=''
fi

hr()   { printf "${C_DIM}%s${C_RST}\n" "------------------------------------------------------------"; }
say()  { printf "${C_HDR}==> %s${C_RST}\n" "$*"; }
ok()   { printf "${C_OK}✓ %s${C_RST}\n" "$*"; }
warn() { printf "${C_WARN}! %s${C_RST}\n" "$*"; }
die()  { printf "${C_ERR}✗ %s${C_RST}\n" "$*" >&2; exit 1; }

confirm() {
  [[ "$ASSUME_YES" == "1" ]] && return 0
  local prompt="${1:-Continue?} [y/N] "
  local ans
  read -r -p "$prompt" ans || true
  [[ "$ans" =~ ^[Yy]$ ]]
}

# ---------- preflight ----------
say "Preflight checks"
: "${NEW_DIRECT_URL:?NEW_DIRECT_URL not set}"
command -v psql      >/dev/null || die "psql not installed"
command -v node      >/dev/null || die "node not installed"
command -v supabase  >/dev/null || warn "supabase CLI not installed (step 6 will skip)"

# Validate password placeholder
if [[ "$NEW_DIRECT_URL" == *"YOUR_PASSWORD"* || "$NEW_DIRECT_URL" == *"<"*">"* ]]; then
  die "NEW_DIRECT_URL still contains a placeholder. Paste the real password."
fi

# Test DB connection
say "Testing connection to new DB"
if ! psql "$NEW_DIRECT_URL" -c "select version();" >/dev/null 2>&1; then
  die "Cannot connect to NEW_DIRECT_URL. Check password / network."
fi
ok "Connected"
hr

# ---------- step gate ----------
should_run() { [[ "$1" -ge "$START_AT" ]]; }

# ---------- 1. Restore schema + data ----------
if should_run 1; then
  say "[1/9] Restore schema + data + storage metadata"
  if confirm "Run 02-restore.sh against new DB?"; then
    ./02-restore.sh
    ok "Restore complete"
  else warn "skipped"; fi
  hr
fi

# ---------- 2. Verify row counts ----------
if should_run 2; then
  say "[2/9] Sanity row counts on new DB"
  psql "$NEW_DIRECT_URL" -c "
    select 'profiles' t, count(*) from public.profiles
    union all select 'wallets', count(*) from public.wallets
    union all select 'casino_transactions', count(*) from public.casino_transactions
    union all select 'casino_games', count(*) from public.casino_games
    order by 1;
  " || warn "row count failed"
  hr
fi

# ---------- 3. Storage migration ----------
if should_run 3; then
  say "[3/9] Migrate storage binaries"
  : "${OLD_URL:?OLD_URL not set}"
  : "${OLD_SERVICE_ROLE_KEY:?OLD_SERVICE_ROLE_KEY not set}"
  : "${NEW_SERVICE_ROLE_KEY:?NEW_SERVICE_ROLE_KEY not set}"
  export NEW_URL="${NEW_URL:-https://smcwrriaraptzjhqdktg.supabase.co}"
  if confirm "Copy all storage objects (may take a while)?"; then
    node 03-storage-migrate.mjs
    ok "Storage migrated"
  else warn "skipped"; fi
  hr
fi

# ---------- 4. Recreate auth users (UUID-preserving) ----------
if should_run 4; then
  say "[4/9] Recreate auth users (UUID-preserving)"
  : "${NEW_SERVICE_ROLE_KEY:?NEW_SERVICE_ROLE_KEY not set}"
  export NEW_URL="${NEW_URL:-https://smcwrriaraptzjhqdktg.supabase.co}"
  if confirm "Recreate ~all users on new project?"; then
    node recreate-users.mjs
    ok "Users recreated"
  else warn "skipped"; fi
  hr
fi

# ---------- 5. Send password resets ----------
if should_run 5; then
  say "[5/9] Send password-reset emails"
  if confirm "Email ALL users a reset link now? (irreversible)"; then
    node send-reset-all.mjs
    ok "Reset emails queued"
  else warn "skipped — run later via: node send-reset-all.mjs"; fi
  hr
fi

# ---------- 6. Deploy edge functions ----------
if should_run 6; then
  say "[6/9] Deploy edge functions to new project"
  if command -v supabase >/dev/null; then
    if confirm "Deploy ~85 edge functions now?"; then
      ./04-deploy-functions.sh smcwrriaraptzjhqdktg
      ok "Functions deployed"
    else warn "skipped"; fi
  else
    warn "supabase CLI missing — install: brew install supabase/tap/supabase"
  fi
  hr
fi

# ---------- 7. Secrets reminder ----------
if should_run 7; then
  say "[7/9] Secrets checklist (MANUAL)"
  warn "Open 05-secrets-checklist.md and paste ~35 secrets into:"
  echo "  https://supabase.com/dashboard/project/smcwrriaraptzjhqdktg/settings/functions"
  confirm "Done? Continue?" || die "Stopping here. Resume with: ./run-all.sh --from 8"
  hr
fi

# ---------- 8. Recreate cron jobs ----------
if should_run 8; then
  say "[8/9] Recreate scheduled jobs"
  if confirm "Install 06-cron-jobs.sql on new DB?"; then
    psql "$NEW_DIRECT_URL" -f 06-cron-jobs.sql
    ok "Cron installed"
  else warn "skipped"; fi
  hr
fi

# ---------- 9. Webhook reminders ----------
if should_run 9; then
  say "[9/9] Webhook cutover (MANUAL)"
  warn "Re-point these to https://smcwrriaraptzjhqdktg.supabase.co/functions/v1/<fn>"
  echo "  • Stripe        -> stripe-webhook"
  echo "  • Razorpay      -> razorpay-webhook"
  echo "  • Resend        -> handle-email-suppression"
  echo "  • Telegram      -> telegram-webhook (use setWebhook API)"
  echo "See 07-webhooks-checklist.md for exact URLs."
  hr
fi

ok "Migration runner complete."
echo
echo "Next: update frontend .env (08-frontend-cutover.md) and run smoke tests (09-smoke-test.md)."
