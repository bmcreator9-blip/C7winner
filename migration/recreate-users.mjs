#!/usr/bin/env node
// recreate-users.mjs — Recreate auth users on NEW project with SAME UUID.
//
// Strategy:
//   1. List all auth.users on OLD project via admin API (paginated).
//   2. For each, call newSb.auth.admin.createUser({ id, email, phone, ... })
//      so existing public.* rows (which reference user_id) stay valid.
//   3. Password is NOT migrated (Option B). After this, run `send-reset-all.mjs`
//      or send users a magic-link / password reset from the new project.
//
// Idempotent: skips users that already exist (by id or email).
//
// Requires env (source .env.migration first):
//   OLD_URL, OLD_SERVICE_ROLE_KEY, NEW_URL, NEW_SERVICE_ROLE_KEY
//
// Usage:
//   node migration/recreate-users.mjs            # dry-run (prints plan)
//   node migration/recreate-users.mjs --execute  # actually creates users

import { createClient } from "@supabase/supabase-js";

const {
  OLD_URL, OLD_SERVICE_ROLE_KEY,
  NEW_URL, NEW_SERVICE_ROLE_KEY,
} = process.env;

const EXECUTE = process.argv.includes("--execute");

if (!OLD_URL || !OLD_SERVICE_ROLE_KEY || !NEW_URL || !NEW_SERVICE_ROLE_KEY) {
  console.error("Missing env. Run: source migration/.env.migration");
  process.exit(1);
}

const oldSb = createClient(OLD_URL, OLD_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const newSb = createClient(NEW_URL, NEW_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

console.log(`Mode: ${EXECUTE ? "EXECUTE" : "DRY-RUN (pass --execute to write)"}`);
console.log(`Source: ${OLD_URL}`);
console.log(`Target: ${NEW_URL}\n`);

// 1. Page through OLD users
const oldUsers = [];
let page = 1;
const PER_PAGE = 1000;
while (true) {
  const { data, error } = await oldSb.auth.admin.listUsers({ page, perPage: PER_PAGE });
  if (error) { console.error("listUsers failed:", error.message); process.exit(1); }
  if (!data.users.length) break;
  oldUsers.push(...data.users);
  console.log(`  fetched page ${page}: +${data.users.length} (total ${oldUsers.length})`);
  if (data.users.length < PER_PAGE) break;
  page++;
}
console.log(`\nTotal users on OLD: ${oldUsers.length}\n`);

// 2. Index existing NEW users by id+email so re-runs are cheap
const newIds = new Set();
const newEmails = new Set();
let p2 = 1;
while (true) {
  const { data, error } = await newSb.auth.admin.listUsers({ page: p2, perPage: PER_PAGE });
  if (error) { console.error("listUsers(new) failed:", error.message); process.exit(1); }
  for (const u of data.users) {
    newIds.add(u.id);
    if (u.email) newEmails.add(u.email.toLowerCase());
  }
  if (data.users.length < PER_PAGE) break;
  p2++;
}
console.log(`Already on NEW: ${newIds.size} users\n`);

// 3. Plan + execute
let created = 0, skipped = 0, failed = 0;
const failures = [];

for (const u of oldUsers) {
  const emailLc = u.email?.toLowerCase();
  if (newIds.has(u.id) || (emailLc && newEmails.has(emailLc))) {
    skipped++;
    continue;
  }

  if (!EXECUTE) {
    console.log(`  PLAN create ${u.id}  ${u.email ?? "(no email)"}  phone=${u.phone ?? "-"}`);
    continue;
  }

  // Build payload. We do NOT set password — user resets after cutover.
  const payload = {
    id: u.id,                            // ← preserve UUID so public.* FKs still match
    email: u.email ?? undefined,
    phone: u.phone ?? undefined,
    email_confirm: !!u.email_confirmed_at,
    phone_confirm: !!u.phone_confirmed_at,
    user_metadata: u.user_metadata ?? {},
    app_metadata: u.app_metadata ?? {},
  };

  const { error } = await newSb.auth.admin.createUser(payload);
  if (error) {
    failed++;
    failures.push({ id: u.id, email: u.email, err: error.message });
    console.error(`  FAIL ${u.id} (${u.email}): ${error.message}`);
  } else {
    created++;
    if (created % 25 === 0) console.log(`  progress: created ${created}`);
  }
}

console.log(`\n=== Summary ===`);
console.log(`  Total OLD users : ${oldUsers.length}`);
console.log(`  Already on NEW  : ${skipped}`);
console.log(`  Created         : ${created}`);
console.log(`  Failed          : ${failed}`);

if (failures.length) {
  console.log(`\nFailures (first 20):`);
  failures.slice(0, 20).forEach((f) => console.log(`  ${f.id} ${f.email} → ${f.err}`));
}

if (!EXECUTE) {
  console.log(`\nDry-run only. Re-run with --execute to write.`);
}
