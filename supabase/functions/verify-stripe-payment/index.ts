// Verifies a Stripe PaymentIntent succeeded and credits the user's casino wallet.
// Idempotent via casino_transactions.reference_id check.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createStripeClient, type StripeEnv } from "../_shared/stripe.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: claimsData, error: claimsErr } = await userClient.auth.getUser(authHeader.replace("Bearer ", ""));
    if (claimsErr || !claimsData?.user?.id) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const userId = claimsData?.user?.id as string;

    const { payment_intent_id } = await req.json().catch(() => ({}));
    if (!payment_intent_id || typeof payment_intent_id !== "string") {
      return new Response(JSON.stringify({ error: "payment_intent_id required" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const env: StripeEnv = Deno.env.get("STRIPE_LIVE_API_KEY") ? "live" : "sandbox";
    const stripe = createStripeClient(env);
    const pi = await stripe.paymentIntents.retrieve(payment_intent_id);

    if (pi.status !== "succeeded") {
      return new Response(JSON.stringify({ success: false, status: pi.status }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    if (pi.metadata?.user_id && pi.metadata.user_id !== userId) {
      return new Response(JSON.stringify({ error: "User mismatch" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const amountUsd = pi.amount / 100;

    // V2: route through ledger engine. Idempotency cache on (user_id, idempotency_key)
    // plus reference_id unique index prevent double-credit of the same PaymentIntent.
    const { error: rpcErr } = await admin.rpc("rpc_process_deposit", {
      p_user_id: userId,
      p_amount: amountUsd,
      p_payment_id: pi.id,
      p_provider: "stripe",
      p_description: `Stripe ${pi.id}`,
    });
    if (rpcErr) {
      const msg = (rpcErr as { message?: string }).message ?? "";
      if (/duplicate key|unique|already_processed|idempot/i.test(msg)) {
        return new Response(JSON.stringify({ success: true, alreadyCredited: true, amount: amountUsd }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      throw rpcErr;
    }

    return new Response(JSON.stringify({ success: true, amount: amountUsd }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    console.error("verify-stripe-payment error", err);
    return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
