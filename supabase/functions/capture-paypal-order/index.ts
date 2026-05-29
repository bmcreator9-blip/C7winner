import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { qualifyReferralAndNotify } from "../_shared/qualify-referral-and-notify.ts";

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

async function fetchOrder(orderId: string, accessToken: string) {
  const r = await fetch(`${PAYPAL_BASE}/v2/checkout/orders/${orderId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return { ok: r.ok, json: await r.json() };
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
    const userId = userData.user.id as string;

    const { orderId } = await req.json().catch(() => ({}));
    if (!orderId || typeof orderId !== "string") {
      return new Response(JSON.stringify({ error: "orderId required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Fast-path: if we've already credited this order, return immediately (no PayPal call).
    const { data: existing } = await admin
      .from("paypal_payment_intents")
      .select("user_id, credited, captured_amount, status")
      .eq("paypal_order_id", orderId)
      .maybeSingle();
    if (existing) {
      if (existing.user_id !== userId) {
        return new Response(JSON.stringify({ error: "Order does not belong to user" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (existing.credited) {
        return new Response(JSON.stringify({
          ok: true,
          credited: existing.captured_amount,
          already_credited: true,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    const accessToken = await getAccessToken();

    // Try capture with retry on transient errors. PayPal 422 INSTRUMENT_DECLINED / ORDER_ALREADY_CAPTURED
    // are non-retryable; treat ORDER_ALREADY_CAPTURED as success (recover state via GET order).
    let cap: any;
    let capStatus = 0;
    let lastErr: string | null = null;
    const MAX_ATTEMPTS = 3;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const capRes = await fetch(`${PAYPAL_BASE}/v2/checkout/orders/${orderId}/capture`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          // Same key on retries → PayPal returns the original capture instead of double-charging
          "PayPal-Request-Id": `c7-cap-${orderId}`,
        },
      });
      capStatus = capRes.status;
      cap = await capRes.json().catch(() => ({}));

      if (capRes.ok) break;

      const issue = cap?.details?.[0]?.issue;
      if (issue === "ORDER_ALREADY_CAPTURED") {
        // Recover by fetching the order — it already has the capture data
        const fresh = await fetchOrder(orderId, accessToken);
        if (fresh.ok) { cap = fresh.json; break; }
      }
      if (issue === "INSTRUMENT_DECLINED" || capRes.status === 422) {
        lastErr = issue || "Payment declined";
        break; // not retryable
      }
      // 5xx / network-ish → retry with backoff
      if (capRes.status >= 500 || capRes.status === 408 || capRes.status === 429) {
        if (attempt < MAX_ATTEMPTS) {
          await new Promise((r) => setTimeout(r, 400 * attempt));
          continue;
        }
      }
      lastErr = cap?.message || `PayPal capture failed (${capRes.status})`;
      break;
    }

    const status = cap?.status;
    const purchaseUnit = cap?.purchase_units?.[0];
    const capture = purchaseUnit?.payments?.captures?.[0];
    const captureStatus = capture?.status;
    const capturedAmount = Number(capture?.amount?.value ?? 0);
    const capturedCurrency = String(capture?.amount?.currency_code ?? "USD").toUpperCase();
    // Conservative static FX → USD (refresh quarterly). Casino balance is USDT, so we credit in USD.
    const FX_TO_USD: Record<string, number> = { USD: 1, GBP: 1.25, EUR: 1.07, INR: 0.0118, CAD: 0.73, AUD: 0.66 };
    const fx = FX_TO_USD[capturedCurrency] ?? 1;
    const amountUsd = Math.round(capturedAmount * fx * 100) / 100;
    const referenceId = purchaseUnit?.reference_id;
    const captureId = capture?.id ?? null;

    if (status !== "COMPLETED" || captureStatus !== "COMPLETED" || amountUsd <= 0) {
      await admin.rpc("mark_paypal_intent_failed", {
        p_order_id: orderId,
        p_reason: lastErr ?? `status=${status} capStatus=${captureStatus} httpStatus=${capStatus}`,
      });
      await admin.from("audit_logs").insert({
        user_id: userId,
        event_type: "paypal_capture_failed",
        event_details: { orderId, status, captureStatus, response: cap },
        source: "edge_function",
      });
      return new Response(JSON.stringify({
        error: lastErr ?? "Payment not completed",
        status, captureStatus,
      }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (referenceId && referenceId !== userId) {
      return new Response(JSON.stringify({ error: "Order does not belong to user" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Atomic, idempotent credit. Repeat calls return original credit (already_credited=true).
    const { data: result, error: rpcErr } = await admin.rpc("record_paypal_capture", {
      p_user_id: userId,
      p_order_id: orderId,
      p_amount_usd: amountUsd,
      p_capture_id: captureId,
    });
    if (rpcErr) {
      return new Response(JSON.stringify({ error: "Credit failed", details: rpcErr.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const r = result as { already_credited: boolean; credited: number; balance: number } | null;
    if (!r?.already_credited) {
      await admin.from("audit_logs").insert({
        user_id: userId,
        event_type: "paypal_deposit",
        event_details: { orderId, captureId, capturedAmount, capturedCurrency, fx, amountUsd, credited: r?.credited },
        amount: r?.credited ?? amountUsd,
        source: "edge_function",
      });
    }

    // Fire referral qualification + emails (idempotent). Only after a fresh credit.
    if (!r?.already_credited) {
      await qualifyReferralAndNotify(userId);
    }

    return new Response(JSON.stringify({
      ok: true,
      credited: r?.credited ?? amountUsd,
      captured_amount: capturedAmount,
      captured_currency: capturedCurrency,
      fx_rate: fx,
      balance: r?.balance ?? null,
      already_credited: !!r?.already_credited,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
