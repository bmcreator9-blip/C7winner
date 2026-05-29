// PayPal webhook receiver for hosted payment links (NCP) + standard captures.
// Verifies signature with PayPal's verify-webhook-signature API, then credits
// the user's casino wallet by matching payer email → profiles.email.
// Unmatched captures are queued for admin resolution.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, paypal-transmission-id, paypal-transmission-time, paypal-cert-url, paypal-auth-algo, paypal-transmission-sig",
};

const PAYPAL_BASE = (Deno.env.get("PAYPAL_MODE") ?? "production").toLowerCase() === "sandbox"
  ? "https://api-m.sandbox.paypal.com"
  : "https://api-m.paypal.com";

async function getAccessToken(): Promise<string> {
  const id = Deno.env.get("PAYPAL_CLIENT_ID")!;
  const secret = Deno.env.get("PAYPAL_SECRET")!;
  const r = await fetch(`${PAYPAL_BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${id}:${secret}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!r.ok) throw new Error(`PayPal token failed: ${await r.text()}`);
  return (await r.json()).access_token as string;
}

async function verifySignature(req: Request, rawBody: string, event: any): Promise<boolean> {
  const webhookId = Deno.env.get("PAYPAL_WEBHOOK_ID");
  if (!webhookId) {
    console.error("PAYPAL_WEBHOOK_ID not configured — refusing webhook");
    return false;
  }
  const accessToken = await getAccessToken();
  const verifyRes = await fetch(`${PAYPAL_BASE}/v1/notifications/verify-webhook-signature`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      auth_algo: req.headers.get("paypal-auth-algo"),
      cert_url: req.headers.get("paypal-cert-url"),
      transmission_id: req.headers.get("paypal-transmission-id"),
      transmission_sig: req.headers.get("paypal-transmission-sig"),
      transmission_time: req.headers.get("paypal-transmission-time"),
      webhook_id: webhookId,
      webhook_event: event,
    }),
  });
  const verify = await verifyRes.json().catch(() => ({}));
  return verify?.verification_status === "SUCCESS";
}

function ok(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return ok({ error: "Method not allowed" }, 405);

  const rawBody = await req.text();
  let event: any;
  try { event = JSON.parse(rawBody); } catch { return ok({ error: "Invalid JSON" }, 400); }

  // 1) Verify signature
  let verified = false;
  try { verified = await verifySignature(req, rawBody, event); } catch (e) {
    console.error("Verify error:", e);
  }
  if (!verified) {
    console.warn("Rejected webhook (signature failed)", { id: event?.id, type: event?.event_type });
    return ok({ error: "Signature verification failed" }, 401);
  }

  const eventType = event?.event_type as string;
  const resource = event?.resource ?? {};

  // We only act on completed captures. Acknowledge other events with 200.
  if (eventType !== "PAYMENT.CAPTURE.COMPLETED") {
    return ok({ ok: true, ignored: eventType });
  }

  const captureId: string | null = resource?.id ?? null;
  const amountUsd = Number(resource?.amount?.value ?? 0);
  const currency = resource?.amount?.currency_code;
  const orderId: string | null = resource?.supplementary_data?.related_ids?.order_id
    ?? resource?.invoice_id
    ?? null;
  // PayPal sends payer email in different shapes depending on integration
  const payerEmail: string | null =
    event?.resource?.payer?.email_address
    ?? resource?.payer?.email_address
    ?? event?.summary?.match(/from ([^ ]+@[^ ]+)/)?.[1]
    ?? null;

  if (!captureId || amountUsd <= 0) {
    console.error("Bad payload", { captureId, amountUsd });
    return ok({ error: "Invalid capture payload" }, 400);
  }
  if (currency && currency !== "USD") {
    console.warn(`Ignoring non-USD capture (${currency})`);
    return ok({ ok: true, ignored: `non-USD: ${currency}` });
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data, error } = await admin.rpc("process_paypal_webhook_capture", {
    p_capture_id: captureId,
    p_order_id: orderId,
    p_payer_email: payerEmail,
    p_amount_usd: amountUsd,
    p_raw: event,
  });
  if (error) {
    console.error("RPC error", error);
    return ok({ error: error.message }, 500);
  }
  return ok({ ok: true, result: data });
});
