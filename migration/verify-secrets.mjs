#!/usr/bin/env node
// verify-secrets.mjs
// Scans supabase/functions/** for Deno.env.get(...) names, fetches the NEW
// project's configured secrets, and reports gaps.
//
// Usage:
//   export SUPABASE_ACCESS_TOKEN=sbp_...
//   node verify-secrets.mjs [--json] [--allow secrets.allow] [--deny secrets.deny]
//
// Flags:
//   --allow FILE   Only require secrets listed in FILE (one per line, # for comments).
//                  Anything not in the allowlist is ignored.
//   --deny FILE    Ignore secrets listed in FILE (e.g. test-only vars).
//   --json         Machine-readable output.
//
// Default deny list (always applied): platform-provided envs.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const JSON_OUT = args.includes("--json");
const ALLOW_FILE = flag("--allow");
const DENY_FILE  = flag("--deny");

const PROJECT_REF = process.env.NEW_PROJECT_REF || "smcwrriaraptzjhqdktg";
const PAT = process.env.SUPABASE_ACCESS_TOKEN;
if (!PAT) {
  console.error("✗ SUPABASE_ACCESS_TOKEN not set");
  console.error("  Get one from https://supabase.com/dashboard/account/tokens");
  process.exit(1);
}

const PLATFORM_PROVIDED = new Set([
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_DB_URL",
  "SUPABASE_PUBLISHABLE_KEY",
]);

function readList(path) {
  if (!path) return new Set();
  if (!existsSync(path)) {
    console.error(`✗ list file not found: ${path}`);
    process.exit(1);
  }
  return new Set(
    readFileSync(path, "utf8")
      .split("\n")
      .map((l) => l.replace(/#.*$/, "").trim())
      .filter(Boolean)
  );
}
const ALLOW = readList(ALLOW_FILE);
const DENY  = readList(DENY_FILE);

const FN_ROOT = join(process.cwd(), "..", "supabase", "functions");

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) out.push(...walk(p));
    else if (/\.(ts|js|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

function scanRequired() {
  const required = new Map();
  const re = /Deno\.env\.get\(\s*["'`]([A-Z0-9_]+)["'`]\s*\)/g;
  for (const file of walk(FN_ROOT)) {
    const src = readFileSync(file, "utf8");
    const fn = file.replace(FN_ROOT + "/", "").split("/")[0];
    let m;
    while ((m = re.exec(src))) {
      const name = m[1];
      if (PLATFORM_PROVIDED.has(name)) continue;
      if (DENY.has(name)) continue;
      if (ALLOW.size && !ALLOW.has(name)) continue;
      if (!required.has(name)) required.set(name, new Set());
      required.get(name).add(fn);
    }
  }
  return required;
}

async function listProjectSecrets() {
  const r = await fetch(
    `https://api.supabase.com/v1/projects/${PROJECT_REF}/secrets`,
    { headers: { Authorization: `Bearer ${PAT}` } }
  );
  if (!r.ok) throw new Error(`Supabase API ${r.status}: ${await r.text()}`);
  return new Set((await r.json()).map((s) => s.name));
}

const required = scanRequired();
const present = await listProjectSecrets();

const missing = [];
const ok = [];
for (const [name, fns] of [...required.entries()].sort()) {
  if (present.has(name)) ok.push(name);
  else missing.push({ name, fns: [...fns].sort() });
}

if (JSON_OUT) {
  console.log(JSON.stringify({ project: PROJECT_REF, required: required.size, ok, missing }, null, 2));
  process.exit(missing.length ? 1 : 0);
}

console.log(`\nProject: ${PROJECT_REF}`);
if (ALLOW.size) console.log(`Allowlist:        ${ALLOW.size} entries (${ALLOW_FILE})`);
if (DENY.size)  console.log(`Denylist:         ${DENY.size} entries (${DENY_FILE})`);
console.log(`Required secrets: ${required.size}`);
console.log(`Present:          ${ok.length}`);
console.log(`Missing:          ${missing.length}\n`);

if (missing.length) {
  console.log("❌ Missing — add at:");
  console.log(`   https://supabase.com/dashboard/project/${PROJECT_REF}/settings/functions\n`);
  for (const { name, fns } of missing) {
    const shown = fns.slice(0, 4).join(", ") + (fns.length > 4 ? "…" : "");
    console.log(`   - ${name.padEnd(38)} (used by: ${shown})`);
  }
  console.log("");
  process.exit(1);
}
console.log("✅ All required secrets are configured. Safe to deploy.\n");
