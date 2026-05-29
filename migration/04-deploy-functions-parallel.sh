#!/usr/bin/env bash
# 04-deploy-functions-parallel.sh
# Parallel deploy of every supabase/functions/* to the NEW project, with
# retry+backoff and a --dry-run planning mode.
#
# Usage:
#   export SUPABASE_ACCESS_TOKEN=sbp_...
#   bash 04-deploy-functions-parallel.sh [CONCURRENCY] [--dry-run] [--max-retries N]
#
# Examples:
#   bash 04-deploy-functions-parallel.sh                 # 6 concurrent, 3 retries
#   bash 04-deploy-functions-parallel.sh 10              # bump concurrency
#   bash 04-deploy-functions-parallel.sh --dry-run       # plan only, no deploys
#   bash 04-deploy-functions-parallel.sh 8 --max-retries 5
set -uo pipefail

: "${NEW_PROJECT_REF:=smcwrriaraptzjhqdktg}"

CONCURRENCY=6
DRY_RUN=0
MAX_RETRIES=3
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)     DRY_RUN=1; shift ;;
    --max-retries) MAX_RETRIES="$2"; shift 2 ;;
    [0-9]*)        CONCURRENCY="$1"; shift ;;
    *)             echo "unknown arg: $1" >&2; exit 1 ;;
  esac
done

if [ "$DRY_RUN" = "0" ]; then
  : "${SUPABASE_ACCESS_TOKEN:?Get a PAT from https://supabase.com/dashboard/account/tokens}"
fi

cd "$(dirname "$0")/.."
mapfile -t FUNCS < <(ls supabase/functions | grep -v '^_')
TOTAL=${#FUNCS[@]}

if [ "$DRY_RUN" = "1" ]; then
  echo "DRY RUN — would deploy $TOTAL functions to $NEW_PROJECT_REF (concurrency=$CONCURRENCY, max-retries=$MAX_RETRIES):"
  printf '  - %s\n' "${FUNCS[@]}"
  echo ""
  echo "Estimated time: ~$(( (TOTAL * 8 + CONCURRENCY - 1) / CONCURRENCY ))s at 8s/fn"
  exit 0
fi

supabase link --project-ref "$NEW_PROJECT_REF" >/dev/null 2>&1 || true

echo "Deploying $TOTAL functions to $NEW_PROJECT_REF (concurrency=$CONCURRENCY, retries=$MAX_RETRIES)"
read -r -p "Proceed? [y/N] " ans
[ "$ans" = "y" ] || { echo "aborted"; exit 1; }

LOG_DIR="$(mktemp -d -t c7-deploy-XXXXXX)"
echo "Per-function logs: $LOG_DIR"

deploy_one() {
  local fn="$1"
  local attempt=1 backoff=2
  while [ "$attempt" -le "$MAX_RETRIES" ]; do
    if supabase functions deploy "$fn" \
         --project-ref "$NEW_PROJECT_REF" --no-verify-jwt \
         > "$LOG_DIR/$fn.log" 2>&1; then
      printf '  \033[32m✓\033[0m %s%s\n' "$fn" \
        "$([ $attempt -gt 1 ] && echo " (attempt $attempt)")"
      return 0
    fi
    if [ "$attempt" -lt "$MAX_RETRIES" ]; then
      printf '  \033[33m↻\033[0m %s  retry %d/%d in %ds\n' "$fn" "$attempt" "$MAX_RETRIES" "$backoff"
      sleep "$backoff"
      backoff=$(( backoff * 2 ))
    fi
    attempt=$(( attempt + 1 ))
  done
  printf '  \033[31m✗\033[0m %s  (see %s/%s.log)\n' "$fn" "$LOG_DIR" "$fn"
  echo "$fn" >> "$LOG_DIR/_failed.txt"
  return 1
}
export -f deploy_one
export NEW_PROJECT_REF SUPABASE_ACCESS_TOKEN LOG_DIR MAX_RETRIES

printf '%s\n' "${FUNCS[@]}" | xargs -n1 -P "$CONCURRENCY" -I{} bash -c 'deploy_one "$@"' _ {}

echo ""
if [ -f "$LOG_DIR/_failed.txt" ]; then
  FAILED=$(wc -l < "$LOG_DIR/_failed.txt" | tr -d ' ')
  echo "⚠️  $FAILED function(s) failed after $MAX_RETRIES attempts. Retry manually:"
  while read -r fn; do
    echo "   supabase functions deploy $fn --project-ref $NEW_PROJECT_REF --no-verify-jwt"
  done < "$LOG_DIR/_failed.txt"
  exit 1
fi
echo "✅ All $TOTAL functions deployed."
