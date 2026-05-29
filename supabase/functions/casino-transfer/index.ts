import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // SECURITY: Always derive userId from verified JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) throw new Error("Unauthorized: missing auth token");
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) throw new Error("Unauthorized: invalid token");
    const userId = user.id;

    const body = await req.json();
    const { direction, amount } = body;

    console.log(`[casino-transfer] userId=${userId} direction=${direction} amount=${amount}`);

    // Handle balance query
    if (direction === "get_balance") {
      const { data } = await supabase
        .from("casino_wallets")
        .select("balance")
        .eq("user_id", userId)
        .eq("currency", "USDT")
        .maybeSingle();
      return new Response(JSON.stringify({ success: true, balance: data?.balance ?? 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!amount || amount <= 0) throw new Error("Invalid amount");
    if (!["to_casino", "from_casino"].includes(direction)) throw new Error("Invalid direction");

    // Atomic transfer via SECURITY DEFINER RPC (uses auth.uid() server-side)
    // We must call as the user, not service role, so auth.uid() resolves correctly.
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: newBalance, error: rpcError } = await userClient.rpc("casino_transfer_atomic", {
      p_direction: direction,
      p_amount: amount,
    });
    if (rpcError) throw new Error(rpcError.message);

    return new Response(JSON.stringify({ success: true, balance: newBalance }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    console.error("[casino-transfer] Error:", raw);
    const isAuth = /Unauthorized/i.test(raw);
    const isKnown = /^(Invalid amount|Invalid direction|INSUFFICIENT|RATE_LIMIT)/i.test(raw);
    const status = isAuth ? 401 : 400;
    const safe = isAuth ? "Unauthorized" : (isKnown ? raw : "Transfer failed");
    return new Response(JSON.stringify({ success: false, error: safe }), {
      status, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
