import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-admin-pin-session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SECRET_NAME = "LEDGER_VAULT_TOKEN";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function mask(token: string) {
  if (!token) return "";
  if (token.length <= 10) return "•".repeat(token.length);
  return token.slice(0, 6) + "•".repeat(token.length - 10) + token.slice(-4);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const authHeader = req.headers.get("Authorization") ?? "";
  const pinToken = req.headers.get("x-admin-pin-session") ?? "";
  if (!authHeader.startsWith("Bearer ") || !pinToken) {
    return json(401, { error: "Unauthorized" });
  }

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userRes, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userRes?.user) return json(401, { error: "Unauthorized" });
  const userId = userRes.user.id;

  const admin = createClient(url, service);

  const { data: isAdmin } = await admin.rpc("has_role", {
    _user_id: userId,
    _role: "admin",
  });
  if (!isAdmin) return json(403, { error: "Admin only" });

  const { data: pinOk } = await userClient.rpc("validate_admin_pin_session", {
    p_token: pinToken,
  });
  if (!pinOk) return json(403, { error: "PIN session required" });

  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const action = body?.action === "regenerate" ? "regenerate" : "get";

  // Helpers to read/write vault.secrets via service role
  const readSecret = async (): Promise<string | null> => {
    const { data, error } = await admin
      .schema("vault" as any)
      .from("decrypted_secrets")
      .select("decrypted_secret")
      .eq("name", SECRET_NAME)
      .maybeSingle();
    if (error) return null;
    return (data as any)?.decrypted_secret ?? null;
  };

  const writeSecret = async (value: string) => {
    const { data: existing } = await admin
      .schema("vault" as any)
      .from("secrets")
      .select("id")
      .eq("name", SECRET_NAME)
      .maybeSingle();
    if (existing?.id) {
      const { error } = await admin.rpc("vault_update_secret" as any, {
        secret_id: existing.id, new_secret: value, new_name: SECRET_NAME,
      });
      if (error) {
        // Fallback to direct update if helper RPC not present
        await admin.schema("vault" as any).from("secrets").update({ secret: value }).eq("id", existing.id);
      }
    } else {
      const { error } = await admin.rpc("vault_create_secret" as any, {
        new_secret: value, new_name: SECRET_NAME,
      });
      if (error) {
        await admin.schema("vault" as any).from("secrets").insert({ name: SECRET_NAME, secret: value });
      }
    }
  };

  try {
    if (action === "regenerate") {
      const next = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
      await writeSecret(next);
      await admin.from("audit_logs").insert({
        user_id: userId,
        event_type: "ledger_vault_token_regenerated",
        event_details: { masked: mask(next) },
        source: "edge",
      });
      return json(200, { ok: true, token: next, masked: mask(next), exists: true });
    }

    const token = await readSecret();
    return json(200, {
      ok: true,
      exists: !!token,
      masked: token ? mask(token) : "",
    });
  } catch (e: any) {
    return json(500, { error: e?.message ?? "Internal error" });
  }
});
