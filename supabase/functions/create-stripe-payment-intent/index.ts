// Creates a Stripe PaymentIntent for native Apple Pay / Google Pay / Card via Express Checkout.
// Routes through the shared connector gateway — no raw STRIPE_SECRET_KEY in use.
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
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: claimsData, error: claimsErr } = await supabase.auth.getUser(authHeader.replace("Bearer ", ""));
    if (claimsErr || !claimsData?.user?.id) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const userId = claimsData?.user?.id as string;

    const body = await req.json().catch(() => ({}));
    const amount = Number(body?.amount);
    const currency = String(body?.currency || "usd").toLowerCase();
    if (!Number.isFinite(amount) || amount < 1 || amount > 10000) {
      return new Response(JSON.stringify({ error: "Amount must be between 1 and 10000" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const env: StripeEnv = Deno.env.get("STRIPE_LIVE_API_KEY") ? "live" : "sandbox";
    const stripe = createStripeClient(env);

    const pi = await stripe.paymentIntents.create({
      amount: Math.round(amount * 100),
      currency,
      automatic_payment_methods: { enabled: true },
      metadata: { user_id: userId, platform: "dreamx", amount_usd: String(amount) },
      description: `DreamX wallet top-up · $${amount}`,
    });

    const publishableKey = Deno.env.get("STRIPE_PUBLISHABLE_KEY") ?? "";
    return new Response(JSON.stringify({
      client_secret: pi.client_secret,
      payment_intent_id: pi.id,
      publishable_key: publishableKey,
      env,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    console.error("create-stripe-payment-intent error", err);
    return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
