// Crash cashout V2 — thin wrapper around rpc_crash_cashout_v2.
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, idempotency-key, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const auth = req.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) throw new Error("Unauthorized");
    const { data: ud } = await supabase.auth.getUser(auth.replace("Bearer ", ""));
    const userId = ud?.user?.id;
    if (!userId) throw new Error("Unauthorized");

    const body = await req.json();
    const idemKey = body.idempotency_key || req.headers.get("idempotency-key");
    if (!idemKey) throw new Error("idempotency_key required");
    if (!body.bet_id || !body.round_id || !Number.isFinite(Number(body.mult_at))) {
      throw new Error("bet_id, round_id, mult_at required");
    }

    const { data, error } = await supabase.rpc("rpc_crash_cashout_v2", {
      p_user_id: userId,
      p_bet_id: body.bet_id,
      p_round_id: body.round_id,
      p_mult_at: Number(body.mult_at),
      p_idempotency_key: idemKey,
    });
    if (error) {
      const m = error.message || "RPC failed";
      const status = /NOT_PENDING/i.test(m) ? 409 : /NOT_FOUND/i.test(m) ? 404 : /INVALID/i.test(m) ? 400 : 500;
      return new Response(JSON.stringify({ success: false, error: m }), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    const msg = String(e?.message || "Unknown error");
    const status = /Unauthorized/.test(msg) ? 401 : /required/i.test(msg) ? 400 : 500;
    return new Response(JSON.stringify({ success: false, error: msg }), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
