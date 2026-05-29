import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    // Require authentication. Payment errors only originate from logged-in
    // users in the app; rejecting anonymous calls prevents audit_logs flooding.
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: u } = await userClient.auth.getUser(authHeader.replace("Bearer ", ""));
    const userId = u?.user?.id;
    if (!userId) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Per-user rate limit: 30 payment-error logs per 5 min window.
    const { data: rlOk } = await admin.rpc("check_rate_limit", {
      _user_id: userId,
      _action_type: "log_payment_error",
      _max_attempts: 30,
      _window_minutes: 5,
    });
    if (rlOk === false) {
      return new Response(JSON.stringify({ error: "Rate limit exceeded" }), {
        status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({} as any));
    const channel = String(body.channel ?? "unknown").slice(0, 32);
    const stage = String(body.stage ?? "unknown").slice(0, 64);
    const code = body.code ? String(body.code).slice(0, 64) : null;
    const message = body.message ? String(body.message).slice(0, 500) : null;
    const debugId = body.debugId ? String(body.debugId).slice(0, 64) : null;
    const amount = Number.isFinite(Number(body.amount)) ? Number(body.amount) : null;
    const currency = body.currency ? String(body.currency).slice(0, 8) : null;
    const orderId = body.orderId ? String(body.orderId).slice(0, 64) : null;

    await admin.from("audit_logs").insert({
      user_id: userId,
      event_type: `payment_error_${channel}`,
      event_details: { channel, stage, code, message, debugId, amount, currency, orderId,
        ua: req.headers.get("user-agent") },
      source: "edge_function",
    });

    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
