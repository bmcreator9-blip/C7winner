#!/usr/bin/env bash
# 04-deploy-functions.sh — Deploy every supabase/functions/* to NEW project.
set -euo pipefail

: "${NEW_PROJECT_REF:?source .env.migration first}"
: "${SUPABASE_ACCESS_TOKEN:?get PAT from https://supabase.com/dashboard/account/tokens}"

# Run from repo root (one level above migration/)
cd "$(dirname "$0")/.."

# Link CLI to NEW project (one-time per machine; safe to re-run)
supabase link --project-ref "$NEW_PROJECT_REF" || true

FUNCS=$(ls supabase/functions | grep -v "^_")
echo "Will deploy $(echo "$FUNCS" | wc -l) functions to $NEW_PROJECT_REF"
echo "$FUNCS" | sed 's/^/  - /'
read -r -p "Proceed? [y/N] " ans
[ "$ans" = "y" ] || { echo "aborted"; exit 1; }

FAIL=()
for f in $FUNCS; do
  echo "==> deploy $f"
  if ! supabase functions deploy "$f" --project-ref "$NEW_PROJECT_REF" --no-verify-jwt; then
    FAIL+=("$f")
  fi
done

echo ""
if [ ${#FAIL[@]} -eq 0 ]; then
  echo "✅ All functions deployed."
else
  echo "⚠️  Failed: ${FAIL[*]}"
  echo "   Retry individually with: supabase functions deploy <name> --project-ref $NEW_PROJECT_REF"
fi
