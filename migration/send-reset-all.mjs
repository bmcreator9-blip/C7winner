#!/usr/bin/env node
// send-reset-all.mjs — After recreate-users.mjs, email every user a password reset
// link from the NEW project so they can set a fresh password and log in.
//
// Usage:
//   node migration/send-reset-all.mjs            # dry-run
//   node migration/send-reset-all.mjs --execute
//
// Rate-limited to 2 emails/sec to stay within Resend free tier.

import { createClient } from "@supabase/supabase-js";

const { NEW_URL, NEW_SERVICE_ROLE_KEY } = process.env;
const EXECUTE = process.argv.includes("--execute");
const REDIRECT_TO = process.env.RESET_REDIRECT_TO || "https://creator74.com/dtx/login";

if (!NEW_URL || !NEW_SERVICE_ROLE_KEY) {
  console.error("Missing env. Run: source migration/.env.migration");
  process.exit(1);
}

const sb = createClient(NEW_URL, NEW_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const users = [];
let page = 1;
while (true) {
  const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) { console.error(error); process.exit(1); }
  for (const u of data.users) if (u.email) users.push(u);
  if (data.users.length < 1000) break;
  page++;
}
console.log(`${users.length} users with email on NEW project. mode=${EXECUTE ? "EXECUTE" : "DRY-RUN"}\n`);

let sent = 0, failed = 0;
for (const u of users) {
  if (!EXECUTE) {
    console.log(`  PLAN reset → ${u.email}`);
    continue;
  }
  const { error } = await sb.auth.resetPasswordForEmail(u.email, { redirectTo: REDIRECT_TO });
  if (error) {
    failed++;
    console.error(`  FAIL ${u.email}: ${error.message}`);
  } else {
    sent++;
    if (sent % 25 === 0) console.log(`  progress: ${sent}/${users.length}`);
  }
  await new Promise((r) => setTimeout(r, 500)); // 2 req/sec
}

console.log(`\nSent: ${sent}, Failed: ${failed}`);
