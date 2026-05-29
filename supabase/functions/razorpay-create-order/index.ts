// Create a Razorpay order and a pending fiat_deposits row.
// Auth: requires a logged-in Supabase user (JWT in Authorization header).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RZP_KEY_ID = Deno.env.get("RAZORPAY_KEY_ID")!;
const RZP_KEY_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json({ error: "missing_auth" }, 401);
    }

    // Verify user via JWT
    const userClient = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) return json({ error: "unauthenticated" }, 401);

    const body = await req.json().catch(() => ({}));
    const amount = Number(body?.amount_inr);
    if (!Number.isFinite(amount) || amount < 100 || amount > 500000) {
      return json({ error: "invalid_amount", message: "amount_inr must be 100-500000" }, 400);
    }

    const receipt = `c7_${user.id.slice(0, 8)}_${Date.now()}`;
    const basic = btoa(`${RZP_KEY_ID}:${RZP_KEY_SECRET}`);

    const rzpResp = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "Authorization": `Basic ${basic}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: Math.round(amount * 100), // paise
        currency: "INR",
        receipt,
        notes: { user_id: user.id },
      }),
    });
    const order = await rzpResp.json();
    if (!rzpResp.ok) {
      console.error("razorpay order error", order);
      return json({ error: "razorpay_error", details: order }, 502);
    }

    // Record pending deposit (service role bypasses RLS)
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { error: insErr } = await admin.from("fiat_deposits").insert({
      user_id: user.id,
      provider: "razorpay",
      provider_order_id: order.id,
      amount_inr: amount,
      currency: "INR",
      status: "created",
      receipt,
    });
    if (insErr) {
      console.error("insert fiat_deposits failed", insErr);
      return json({ error: "db_error", message: insErr.message }, 500);
    }

    return json({
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: RZP_KEY_ID,
      receipt,
    });
  } catch (e) {
    console.error("create-order fatal", e);
    return json({ error: "internal", message: String(e) }, 500);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
