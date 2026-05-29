// F4 admin containment ops. PIN-gated, calls F4 RPCs.
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-admin-pin-session",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const auth = req.headers.get("Authorization") ?? "";
    const pinToken = req.headers.get("x-admin-pin-session") ?? "";
    if (!auth || !pinToken) {
      return new Response(JSON.stringify({ error: "missing_auth" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const userClient = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return new Response(JSON.stringify({ error: "unauthenticated" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const sb = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    // role check
    const { data: roles } = await sb.from("user_roles").select("role").eq("user_id", user.id);
    if (!(roles ?? []).some((r: any) => r.role === "admin")) {
      return new Response(JSON.stringify({ error: "forbidden" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Verify PIN freshness — admin-pin token expected to have been issued recently
    const { data: pin } = await sb.from("admin_pin_sessions").select("created_at,token,user_id").eq("token", pinToken).maybeSingle();
    const fresh = pin && pin.user_id === user.id && (Date.now() - new Date(pin.created_at).getTime()) < 5 * 60_000;
    if (!fresh) {
      return new Response(JSON.stringify({ error: "pin_expired", needs_pin: true }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json();
    const op = String(body.op ?? "");

    // We invoke RPCs as the user so auth.uid() / assert_admin_high_risk works
    const asUser = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } } });

    let result: any;
    switch (op) {
      case "reset_breaker":
        result = await asUser.rpc("rpc_reset_breaker", { p_scope: body.scope, p_reason: body.reason ?? "manual" });
        break;
      case "trip_breaker":
        result = await asUser.rpc("rpc_trip_breaker", { p_scope: body.scope, p_reason: body.reason ?? "manual", p_metadata: body.metadata ?? {}, p_auto_reset_minutes: body.auto_reset_minutes ?? null });
        break;
      case "quarantine_wallet":
        result = await asUser.rpc("rpc_quarantine_wallet", { p_user_id: body.user_id, p_reason: body.reason ?? "manual" });
        break;
      case "release_quarantine":
        result = await asUser.rpc("rpc_release_quarantine", { p_user_id: body.user_id, p_reason: body.reason ?? "manual" });
        break;
      case "safe_recompute":
        result = await asUser.rpc("rpc_safe_recompute_wallet", { p_user_id: body.user_id, p_reason: body.reason ?? "manual", p_force: !!body.force });
        break;
      case "release_due_holds":
        result = await asUser.rpc("rpc_release_due_holds");
        break;
      case "replay_attestation":
        result = await asUser.rpc("rpc_replay_attestation", { p_date: body.date });
        break;
      default:
        return new Response(JSON.stringify({ error: "unknown_op" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (result.error) {
      return new Response(JSON.stringify({ ok: false, error: result.error.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ ok: true, data: result.data }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String((e as Error).message) }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
