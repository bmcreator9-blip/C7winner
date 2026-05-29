import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const PAYPAL_BASE = (Deno.env.get("PAYPAL_MODE") ?? "production").toLowerCase() === "sandbox"
  ? "https://api-m.sandbox.paypal.com"
  : "https://api-m.paypal.com";

async function getAccessToken() {
  const id = Deno.env.get("PAYPAL_CLIENT_ID")!;
  const secret = Deno.env.get("PAYPAL_SECRET")!;
  const auth = btoa(`${id}:${secret}`);
  const r = await fetch(`${PAYPAL_BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!r.ok) throw new Error(`PayPal token failed: ${await r.text()}`);
  return (await r.json()).access_token as string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await userClient.auth.getUser(token);
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = userData.user.id;

    const { amount, currency: rawCurrency } = await req.json().catch(() => ({}));
    const allowed = ["USD", "GBP", "EUR", "INR", "CAD", "AUD"] as const;
    const currency = (typeof rawCurrency === "string" && (allowed as readonly string[]).includes(rawCurrency.toUpperCase()))
      ? rawCurrency.toUpperCase()
      : "USD";
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt < 1 || amt > 1000000) {
      return new Response(JSON.stringify({ error: "Amount must be between 1 and 1000000" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const amtRounded = +amt.toFixed(2);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Idempotency: reuse a still-open intent for the same user/amount in the last 90s (USD only — DB stores amount_usd).
    if (currency === "USD") {
      const { data: recent } = await admin.rpc("find_recent_paypal_intent", {
        p_user_id: userId,
        p_amount: amtRounded,
      });
      const existing = Array.isArray(recent) ? recent[0] : recent;
      if (existing?.paypal_order_id) {
        return new Response(JSON.stringify({ orderId: existing.paypal_order_id, id: existing.paypal_order_id, reused: true, currency }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const accessToken = await getAccessToken();
    const orderRes = await fetch(`${PAYPAL_BASE}/v2/checkout/orders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        // Ask PayPal to dedupe identical requests on their side too
        "PayPal-Request-Id": `c7-${userId}-${currency}-${amtRounded}-${Math.floor(Date.now() / 30000)}`,
      },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [{
          reference_id: userId,
          description: "C7 Casino deposit",
          custom_id: `cur:${currency}`,
          amount: { currency_code: currency, value: amtRounded.toFixed(2) },
        }],
        application_context: {
          brand_name: "C7 Casino",
          user_action: "PAY_NOW",
          shipping_preference: "NO_SHIPPING",
        },
      }),
    });
    const order = await orderRes.json();
    if (!orderRes.ok) {
      return new Response(JSON.stringify({ error: "PayPal order create failed", details: order }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Persist intent (idempotent on order_id)
    await admin.rpc("record_paypal_intent", {
      p_user_id: userId,
      p_amount: amtRounded,
      p_order_id: order.id,
    });

    return new Response(JSON.stringify({ orderId: order.id, id: order.id, currency }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
