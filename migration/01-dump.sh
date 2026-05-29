#!/usr/bin/env bash
# 01-dump.sh — Dump schema, data, and auth from OLD project.
set -euo pipefail

: "${OLD_DIRECT_URL:?source .env.migration first}"
mkdir -p dumps
TS=$(date +%Y%m%d-%H%M%S)

echo "==> [1/4] Roles (no passwords needed; we recreate ours)..."
pg_dump "$OLD_DIRECT_URL" \
  --schema-only \
  --no-owner --no-privileges \
  --schema=public \
  --schema=extensions \
  --file="dumps/01-schema-public-${TS}.sql"

echo "==> [2/4] Public + extensions DATA..."
pg_dump "$OLD_DIRECT_URL" \
  --data-only \
  --disable-triggers \
  --no-owner --no-privileges \
  --schema=public \
  --file="dumps/02-data-public-${TS}.sql"

echo "==> [3/4] auth.users + auth.identities (passwords + OAuth links)..."
pg_dump "$OLD_DIRECT_URL" \
  --data-only \
  --no-owner --no-privileges \
  --table='auth.users' \
  --table='auth.identities' \
  --table='auth.mfa_factors' \
  --table='auth.sessions' \
  --column-inserts \
  --file="dumps/03-auth-${TS}.sql"

echo "==> [4/4] storage.buckets + storage.objects metadata..."
pg_dump "$OLD_DIRECT_URL" \
  --data-only \
  --no-owner --no-privileges \
  --table='storage.buckets' \
  --table='storage.objects' \
  --column-inserts \
  --file="dumps/04-storage-meta-${TS}.sql"

# Symlink "latest" for convenience
ln -sf "01-schema-public-${TS}.sql" dumps/latest-schema.sql
ln -sf "02-data-public-${TS}.sql"   dumps/latest-data.sql
ln -sf "03-auth-${TS}.sql"          dumps/latest-auth.sql
ln -sf "04-storage-meta-${TS}.sql"  dumps/latest-storage.sql

echo "✅ Dump complete. Files under migration/dumps/"
ls -lh dumps/ | tail -n +2
