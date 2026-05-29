#!/usr/bin/env node
// 03-storage-migrate.mjs — Copy all objects from OLD buckets → NEW buckets.
// Requires service-role keys for both projects.
import { createClient } from "@supabase/supabase-js";

const {
  OLD_URL, OLD_SERVICE_ROLE_KEY,
  NEW_URL, NEW_SERVICE_ROLE_KEY,
} = process.env;

if (!OLD_URL || !OLD_SERVICE_ROLE_KEY || !NEW_URL || !NEW_SERVICE_ROLE_KEY) {
  console.error("source .env.migration first");
  process.exit(1);
}

const oldSb = createClient(OLD_URL, OLD_SERVICE_ROLE_KEY);
const newSb = createClient(NEW_URL, NEW_SERVICE_ROLE_KEY);

async function listAll(sb, bucket, prefix = "") {
  const out = [];
  let offset = 0;
  while (true) {
    const { data, error } = await sb.storage.from(bucket).list(prefix, {
      limit: 1000, offset, sortBy: { column: "name", order: "asc" },
    });
    if (error) throw error;
    if (!data?.length) break;
    for (const item of data) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) {
        // folder — recurse
        const sub = await listAll(sb, bucket, path);
        out.push(...sub);
      } else {
        out.push(path);
      }
    }
    if (data.length < 1000) break;
    offset += 1000;
  }
  return out;
}

async function migrateBucket(bucket, isPublic) {
  console.log(`\n=== Bucket: ${bucket} (public=${isPublic}) ===`);

  // Ensure target bucket exists
  const { error: cErr } = await newSb.storage.createBucket(bucket, { public: isPublic });
  if (cErr && !String(cErr.message).includes("already exists")) {
    console.warn(`  createBucket warn: ${cErr.message}`);
  }

  const paths = await listAll(oldSb, bucket);
  console.log(`  ${paths.length} objects`);
  let ok = 0, fail = 0;

  for (const p of paths) {
    try {
      const { data: blob, error: dErr } = await oldSb.storage.from(bucket).download(p);
      if (dErr) throw dErr;
      const buf = Buffer.from(await blob.arrayBuffer());
      const { error: uErr } = await newSb.storage.from(bucket).upload(p, buf, {
        upsert: true, contentType: blob.type || "application/octet-stream",
      });
      if (uErr) throw uErr;
      ok++;
      if (ok % 50 === 0) console.log(`    progress ${ok}/${paths.length}`);
    } catch (e) {
      fail++;
      console.error(`  FAIL ${p}: ${e.message}`);
    }
  }
  console.log(`  done bucket=${bucket} ok=${ok} fail=${fail}`);
}

const { data: buckets, error } = await oldSb.storage.listBuckets();
if (error) { console.error(error); process.exit(1); }
console.log("Source buckets:", buckets.map((b) => b.name).join(", "));

for (const b of buckets) {
  await migrateBucket(b.name, b.public);
}
console.log("\n✅ Storage migration complete.");
