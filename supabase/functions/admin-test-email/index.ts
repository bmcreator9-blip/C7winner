import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-admin-pin-session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const SAMPLE_EVENTS: Record<string, { event: string; data: Record<string, any> }> = {
  signup_welcome: { event: "signup_welcome", data: { app_url: "https://dreamcoin74.com/dtx" } },
  deposit_credited: {
    event: "deposit_credited",
    data: { amount: 250, currency: "USDT", chain: "ETH", tx_code: "TEST-DEP-001", tx_hash: "0xabc1234567890def1234567890" },
  },
  withdrawal_approved: {
    event: "withdrawal_approved",
    data: { amount: 100, currency: "USDT", chain: "ETH", tx_code: "TEST-WD-001", address: "0xabc...def" },
  },
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Unauthorized");
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !user) throw new Error("Unauthorized");

    const { data: isAdmin } = await admin.rpc("has_role", { _user_id: user.id, _role: "admin" });
    if (!isAdmin) throw new Error("Forbidden: admin role required");

    const pinToken = req.headers.get("x-admin-pin-session");
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!pinToken || !UUID_RE.test(pinToken)) throw new Error("Admin PIN session required");
    const { data: pinSession } = await admin
      .from("admin_pin_sessions")
      .select("user_id, expires_at")
      .eq("token", pinToken)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (!pinSession || pinSession.user_id !== user.id) throw new Error("Admin PIN session invalid or expired");

    const { kind } = await req.json();
    const spec = SAMPLE_EVENTS[kind];
    if (!spec) throw new Error("Unknown email kind");

    const email = user.email;
    if (!email) throw new Error("Admin has no email on file");

    const resp = await fetch(`${SUPABASE_URL}/functions/v1/notify-event`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": SERVICE_ROLE,
      },
      body: JSON.stringify({ user_id: user.id, email, event: spec.event, data: spec.data }),
    });
    const out = await resp.text();
    if (!resp.ok) throw new Error(`notify-event failed: ${out}`);

    return new Response(JSON.stringify({ ok: true, sent_to: email, kind }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("admin-test-email error", e);
    return new Response(JSON.stringify({ error: e?.message || "Unknown error" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
