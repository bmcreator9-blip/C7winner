import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { createHmac } from "node:crypto";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

    const adminBoot = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: cfg } = await adminBoot
      .from("payment_gateway_keys")
      .select("key, value")
      .eq("key", "razorpay_key_secret")
      .maybeSingle();
    const KEY_SECRET = (cfg?.value || Deno.env.get("RAZORPAY_KEY_SECRET") || "").trim();
    if (!KEY_SECRET) return json({ error: "Razorpay not configured" }, 500);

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

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = await req.json();
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return json({ error: "Missing fields" }, 400);
    }

    const expected = createHmac("sha256", KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");
    if (expected !== razorpay_signature) {
      return json({ error: "Invalid signature" }, 400);
    }

    // Ownership check before any state change
    const { data: orderPreview } = await admin
      .from("razorpay_orders")
      .select("user_id")
      .eq("razorpay_order_id", razorpay_order_id)
      .maybeSingle();
    if (!orderPreview) return json({ error: "Order not found" }, 404);
    if (orderPreview.user_id !== userId) return json({ error: "Order does not belong to user" }, 403);

    // Atomic claim: only one concurrent caller (verify OR webhook) wins the credit
    const { data: claimedRows } = await admin.rpc("razorpay_claim_credit", {
      p_razorpay_order_id: razorpay_order_id,
    });
    const claimed = Array.isArray(claimedRows) ? claimedRows[0] : claimedRows;
    if (!claimed) {
      // Already credited by webhook or earlier call — idempotent success
      const { data: existing } = await admin
        .from("razorpay_orders")
        .select("amount_usdt")
        .eq("razorpay_order_id", razorpay_order_id)
        .maybeSingle();
      return json({ ok: true, already: true, amount_usdt: Number(existing?.amount_usdt ?? 0) });
    }

    // V2: route through ledger engine (breakers, hash chain, idempotency cache)
    const { error: credErr } = await admin.rpc("rpc_process_deposit", {
      p_user_id: userId,
      p_amount: Number(claimed.amount_usdt),
      p_payment_id: String(claimed.id),
      p_provider: "razorpay",
      p_description: `Razorpay UPI/Card ₹${claimed.amount_inr} → $${Number(claimed.amount_usdt).toFixed(2)}`,
    });
    if (credErr) {
      console.error("rpc_process_deposit", credErr);
      // Best-effort rollback so a retry can succeed
      await admin.from("razorpay_orders")
        .update({ credited: false, credited_at: null })
        .eq("id", claimed.id);
      return json({ error: "Credit failed" }, 500);
    }

    // Update wallet totals + mark order paid
    const { data: w } = await admin
      .from("casino_wallets")
      .select("total_deposited")
      .eq("user_id", userId)
      .eq("currency", "USDT")
      .maybeSingle();
    await admin
      .from("casino_wallets")
      .update({ total_deposited: Number(w?.total_deposited ?? 0) + Number(claimed.amount_usdt) })
      .eq("user_id", userId)
      .eq("currency", "USDT");

    await admin
      .from("razorpay_orders")
      .update({ razorpay_payment_id, status: "paid" })
      .eq("id", claimed.id);

    return json({ ok: true, amount_usdt: Number(claimed.amount_usdt) });
  } catch (e) {
    console.error("verify-razorpay-payment", e);
    return json({ error: e instanceof Error ? e.message : "Internal error" }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
