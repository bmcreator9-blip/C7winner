#!/usr/bin/env bash
# resume-from.sh — Shortcut to resume run-all.sh at a specific step.
# Usage: ./resume-from.sh <step-number> [--yes]
set -euo pipefail
cd "$(dirname "$0")"
STEP="${1:?usage: ./resume-from.sh <step-number 1-9> [--yes]}"
shift || true
exec ./run-all.sh --from "$STEP" "$@"
