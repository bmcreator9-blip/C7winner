// One-shot bootstrap: copies CRON_SECRET from edge env into vault.secrets.
// Requires a service-role bearer token — no anonymous callers, no length leak.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  // Require service-role bearer token (constant-time-ish compare).
  const auth = req.headers.get("Authorization") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const presented = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!serviceKey || presented.length !== serviceKey.length) {
    return json({ error: "Unauthorized" }, 401);
  }
  let ok = 0;
  for (let i = 0; i < serviceKey.length; i++) ok |= serviceKey.charCodeAt(i) ^ presented.charCodeAt(i);
  if (ok !== 0) return json({ error: "Unauthorized" }, 401);

  const secret = Deno.env.get("CRON_SECRET");
  if (!secret) return json({ error: "not configured" }, 500);

  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    serviceKey,
    { auth: { persistSession: false } },
  );
  const { error } = await sb.rpc("upsert_vault_secret", { p_name: "CRON_SECRET", p_value: secret });
  if (error) return json({ error: "vault write failed" }, 500);

  // Do NOT return secret length — just acknowledge success.
  return json({ ok: true });
});
