import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Server-side exchange rates (in production, fetch from oracle)
const EXCHANGE_RATES: Record<string, number> = {
  DXC: 1.18,
  USDT: 1.0,
  AED: 3.67,
  USD: 1.0,
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("No authorization header");

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabaseClient.auth.getUser(token);
    
    if (authError || !user) throw new Error("Unauthorized");

    const { from_amount, from_token, to_token } = await req.json();

    // Validation
    if (!from_amount || from_amount <= 0) {
      throw new Error("Invalid amount");
    }

    if (!from_token || !to_token) {
      throw new Error("Invalid tokens");
    }

    if (from_token === to_token) {
      throw new Error("Cannot swap same token");
    }

    if (!EXCHANGE_RATES[from_token] || !EXCHANGE_RATES[to_token]) {
      throw new Error("Unsupported token");
    }

    // Check rate limit
    const { data: rateLimitOk } = await supabaseClient.rpc("check_rate_limit", {
      _user_id: user.id,
      _action_type: "swap",
      _max_attempts: 20,
      _window_minutes: 60
    });

    if (!rateLimitOk) {
      throw new Error("Too many swap requests. Please try again later.");
    }

    // Calculate swap amount using server-side rates
    const fromRate = EXCHANGE_RATES[from_token];
    const toRate = EXCHANGE_RATES[to_token];
    const to_amount = (from_amount * fromRate) / toRate;

    // Atomic swap via SECURITY DEFINER RPC (race-safe)
    const { error: swapError } = await supabaseClient.rpc("atomic_portfolio_swap", {
      p_from_token: from_token,
      p_to_token: to_token,
      p_from_amount: from_amount,
      p_to_amount: to_amount,
    });
    if (swapError) throw new Error(swapError.message || "Swap failed");

    // Create transaction record
    const { data: transaction, error: txError } = await supabaseClient
      .from("transactions")
      .insert({
        user_id: user.id,
        type: "swap",
        from_token: from_token,
        to_token: to_token,
        amount: from_amount,
        to_amount: to_amount,
        status: "completed",
      })
      .select()
      .single();

    if (txError) throw txError;

    // Log audit event
    await supabaseClient.rpc("log_audit_event", {
      _user_id: user.id,
      _event_type: "token_swap",
      _event_details: {
        from_token: from_token,
        from_amount: from_amount,
        to_token: to_token,
        to_amount: to_amount,
        exchange_rate: to_amount / from_amount,
        transaction_id: transaction.id
      },
      _ip_address: req.headers.get("x-forwarded-for"),
      _user_agent: req.headers.get("user-agent")
    });

    return new Response(JSON.stringify({ 
      success: true,
      transaction_id: transaction.id,
      to_amount: to_amount,
      exchange_rate: to_amount / from_amount
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });

  } catch (error) {
    console.error("Swap error:", error);
    
    // Log failed attempt
    try {
      const authHeader = req.headers.get("Authorization");
      if (authHeader) {
        const token = authHeader.replace("Bearer ", "");
        const { data: { user } } = await supabaseClient.auth.getUser(token);
        if (user) {
          await supabaseClient.rpc("log_audit_event", {
            _user_id: user.id,
            _event_type: "token_swap_failed",
            _event_details: { error: error instanceof Error ? error.message : String(error) },
            _ip_address: req.headers.get("x-forwarded-for"),
            _user_agent: req.headers.get("user-agent")
          });
        }
      }
    } catch (logError) {
      console.error("Failed to log error:", logError);
    }

    const errorMessage = error instanceof Error ? error.message : "Failed to process swap";
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});
