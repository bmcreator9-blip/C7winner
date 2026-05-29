import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const INR_PER_USDT = 83;

// USDT (USD-pegged) per 1 unit of the source currency.
// Update these or move to DB later if you need live FX.
const USDT_PER_UNIT: Record<string, number> = {
  INR: 1 / INR_PER_USDT,
  USD: 1,
  EUR: 1.08,
  GBP: 1.27,
  AED: 0.27,
  SGD: 0.74,
  AUD: 0.66,
  CAD: 0.73,
  MYR: 0.21,
  HKD: 0.13,
};

// Razorpay minimum charge per currency (in major units, approx)
const MIN_AMOUNT: Record<string, number> = {
  INR: 100, USD: 1, EUR: 1, GBP: 1, AED: 4, SGD: 2, AUD: 2, CAD: 2, MYR: 5, HKD: 10,
};
const MAX_AMOUNT: Record<string, number> = {
  INR: 500000, USD: 5000, EUR: 5000, GBP: 5000, AED: 18000, SGD: 6500, AUD: 7500, CAD: 6800, MYR: 23000, HKD: 38000,
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const token = authHeader.replace("Bearer ", "");
    const { data: claimsData, error: claimsErr } = await supabase.auth.getUser(token);
    if (claimsErr || !claimsData?.user) return json({ error: "Unauthorized" }, 401);
    const userId = claimsData?.user?.id as string;
    const email = (claimsData?.user.email as string | undefined) ?? undefined;

    // Read keys from DB (admin_casino_config-style key/value table), fall back to env
    const { data: configs } = await admin
      .from("payment_gateway_keys")
      .select("key, value")
      .in("key", ["razorpay_key_id", "razorpay_key_secret"]);
    const KEY_ID = (configs?.find((c: any) => c.key === "razorpay_key_id")?.value || Deno.env.get("RAZORPAY_KEY_ID") || "").trim();
    const KEY_SECRET = (configs?.find((c: any) => c.key === "razorpay_key_secret")?.value || Deno.env.get("RAZORPAY_KEY_SECRET") || "").trim();
    console.log("[razorpay] source=", configs?.find((c: any) => c.key === "razorpay_key_id")?.value ? "db" : "env",
      "key_prefix=", KEY_ID.substring(0, 12), "key_len=", KEY_ID.length, "secret_len=", KEY_SECRET.length);
    if (!KEY_ID || !KEY_SECRET) return json({ error: "Razorpay not configured" }, 500);
    if (!KEY_ID.startsWith("rzp_live_") && !KEY_ID.startsWith("rzp_test_")) {
      return json({ error: "Invalid RAZORPAY_KEY_ID format (must start with rzp_live_ or rzp_test_)" }, 500);
    }

    const body = await req.json().catch(() => ({}));
    // Backwards compatible: legacy callers send amount_inr, new callers send amount + currency
    const currency = String(body?.currency || "INR").toUpperCase();
    if (!USDT_PER_UNIT[currency]) {
      return json({ error: `Unsupported currency: ${currency}` }, 400);
    }
    const amount = Number(body?.amount ?? body?.amount_inr);
    const min = MIN_AMOUNT[currency];
    const max = MAX_AMOUNT[currency];
    if (!Number.isFinite(amount) || amount < min || amount > max) {
      return json({ error: `Amount must be between ${min} and ${max} ${currency}` }, 400);
    }

    const { data: rlOk } = await admin.rpc("check_rate_limit", {
      _user_id: userId,
      _action_type: "razorpay_order_create",
      _max_attempts: 5,
      _window_minutes: 10,
    });
    if (rlOk === false) return json({ error: "Too many attempts. Try again later." }, 429);

    // Razorpay India accounts only accept INR by default.
    // Default: auto-convert any non-INR amount to equivalent INR so payment ALWAYS reaches Razorpay.
    // Set auto_convert_to_inr=false to attempt native foreign currency (needs international enablement).
    const autoConvert = body?.auto_convert_to_inr !== false && currency !== "INR";
    const chargeCurrency = autoConvert ? "INR" : currency;
    const chargeAmount = autoConvert
      ? Math.round(amount * USDT_PER_UNIT[currency] * INR_PER_USDT * 100) / 100
      : amount;
    const amountMinor = Math.round(chargeAmount * 100);
    const amountUsdt = Math.round(amount * USDT_PER_UNIT[currency] * 1e8) / 1e8;
    const receipt = `dtx_${userId.slice(0, 8)}_${Date.now()}`;

    const basic = btoa(`${KEY_ID}:${KEY_SECRET}`);
    let r = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Basic ${basic}` },
      body: JSON.stringify({
        amount: amountMinor,
        currency: chargeCurrency,
        receipt,
        notes: { user_id: userId, usdt_amount: String(amountUsdt), display_currency: currency, source_amount: String(amount) },
      }),
    });
    let order = await r.json();

    // Fallback: if Razorpay rejects a foreign currency, retry as INR
    if (!r.ok && !autoConvert && currency !== "INR") {
      const inrAmount = Math.round(amount * USDT_PER_UNIT[currency] * INR_PER_USDT * 100) / 100;
      const inrMinor = Math.round(inrAmount * 100);
      console.warn("[razorpay] foreign currency rejected, retrying as INR", currency, "->", inrAmount);
      r = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Basic ${basic}` },
        body: JSON.stringify({
          amount: inrMinor,
          currency: "INR",
          receipt,
          notes: { user_id: userId, usdt_amount: String(amountUsdt), display_currency: currency, source_amount: String(amount), auto_converted: "true" },
        }),
      });
      order = await r.json();
    }

    if (!r.ok || !order?.id) {
      console.error("razorpay order error status=", r.status, "body=", JSON.stringify(order));
      return json({
        error: order?.error?.description || "Razorpay order failed",
        code: order?.error?.code,
        razorpay_status: r.status,
      }, 502);
    }

    await admin.from("razorpay_orders").insert({
      user_id: userId,
      razorpay_order_id: order.id,
      amount,
      currency,
      amount_inr: order.currency === "INR" ? order.amount / 100 : Math.round(amountUsdt * INR_PER_USDT * 100) / 100,
      amount_usdt: amountUsdt,
      inr_per_usdt: INR_PER_USDT,
      status: "created",
      notes: { receipt, email, display_currency: currency, charge_currency: order.currency, source_amount: amount },
    });

    return json({
      key_id: KEY_ID,
      order_id: order.id,
      amount_minor: order.amount,
      amount,
      amount_usdt: amountUsdt,
      currency: order.currency,
      display_currency: currency,
      auto_converted: order.currency !== currency,
      email,
    });
  } catch (e) {
    console.error("create-razorpay-order", e);
    return json({ error: e instanceof Error ? e.message : "Internal error" }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
