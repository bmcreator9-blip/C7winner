// Razorpay webhook: verifies HMAC-SHA256 signature and credits wallet idempotently.
// Configure in Razorpay dashboard: URL = https://<project>.functions.supabase.co/razorpay-webhook
// Subscribe to events: payment.captured, payment.failed
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WEBHOOK_SECRET = Deno.env.get("RAZORPAY_WEBHOOK_SECRET")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("method_not_allowed", { status: 405 });

  const signature = req.headers.get("x-razorpay-signature") ?? "";
  const rawBody = await req.text();

  // HMAC-SHA256 verify
  const ok = await verifyHmac(rawBody, signature, WEBHOOK_SECRET);
  if (!ok) {
    console.warn("razorpay-webhook: bad signature");
    return new Response("invalid_signature", { status: 401 });
  }

  let evt: any;
  try { evt = JSON.parse(rawBody); } catch {
    return new Response("bad_json", { status: 400 });
  }

  const event = evt?.event as string;
  const payment = evt?.payload?.payment?.entity;
  if (!payment) return new Response("no_payment", { status: 200 });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  if (event === "payment.captured") {
    const amountInr = Number(payment.amount) / 100;
    const { data, error } = await admin.rpc("rpc_credit_fiat_deposit", {
      _provider: "razorpay",
      _order_id: payment.order_id,
      _payment_id: payment.id,
      _signature: signature,
      _amount_inr: amountInr,
    });
    if (error) {
      console.error("rpc_credit_fiat_deposit failed", error);
      return new Response("rpc_error", { status: 500 });
    }
    console.log("credited", data);
    return new Response("ok", { status: 200 });
  }

  if (event === "payment.failed") {
    await admin.from("fiat_deposits")
      .update({ status: "failed", provider_payment_id: payment.id })
      .eq("provider", "razorpay")
      .eq("provider_order_id", payment.order_id);
    return new Response("ok", { status: 200 });
  }

  // Other events acked but ignored
  return new Response("ignored", { status: 200 });
});

async function verifyHmac(body: string, signature: string, secret: string): Promise<boolean> {
  if (!signature || !secret) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const expected = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  // constant-time compare
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
