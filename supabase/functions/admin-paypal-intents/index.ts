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

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await userClient.auth.getUser(token);
    if (userErr || !userData?.user) return json({ error: "Unauthorized" }, 401);
    const callerId = userData.user.id;

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: isAdmin } = await admin.rpc("has_role", {
      _user_id: callerId,
      _role: "admin",
    });
    if (!isAdmin) return json({ error: "Forbidden" }, 403);

    const body = await req.json().catch(() => ({}));
    const action = (body.action as string) ?? "list";

    // Require admin PIN session for any mutating action
    if (action !== "list") {
      const pinToken = req.headers.get("x-admin-pin-session");
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!pinToken || !UUID_RE.test(pinToken)) return json({ error: "Admin PIN session required" }, 401);
      const { data: pinSession } = await admin
        .from("admin_pin_sessions")
        .select("user_id, expires_at")
        .eq("token", pinToken)
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();
      if (!pinSession || pinSession.user_id !== callerId) return json({ error: "PIN session invalid" }, 401);
    }


    // ---- LIST ----
    if (action === "list") {
      const status = body.status as string | undefined; // 'created' | 'captured' | 'failed' | 'cancelled' | 'all'
      const search = (body.search as string | undefined)?.trim();
      const limit = Math.min(Number(body.limit ?? 100), 500);

      let q = admin
        .from("paypal_payment_intents")
        .select("id,user_id,amount_usd,paypal_order_id,status,captured_amount,credited,capture_id,last_error,created_at,updated_at")
        .order("created_at", { ascending: false })
        .limit(limit);

      if (status && status !== "all") q = q.eq("status", status);
      if (search) {
        if (search.length >= 8 && /^[a-f0-9-]+$/i.test(search)) {
          q = q.or(`paypal_order_id.eq.${search},user_id.eq.${search},capture_id.eq.${search}`);
        } else {
          q = q.ilike("paypal_order_id", `%${search}%`);
        }
      }

      const { data: intents, error } = await q;
      if (error) return json({ error: error.message }, 500);

      // Pull emails for the involved users
      const userIds = Array.from(new Set((intents ?? []).map((r) => r.user_id))).filter(Boolean);
      const emailMap: Record<string, string> = {};
      if (userIds.length > 0) {
        const { data: profiles } = await admin
          .from("profiles")
          .select("id,email,full_name")
          .in("id", userIds);
        for (const p of (profiles ?? []) as any[]) {
          emailMap[p.id] = p.email || p.full_name || "";
        }
      }

      const counts = {
        created: 0,
        captured: 0,
        failed: 0,
        cancelled: 0,
      };
      const { data: agg } = await admin
        .from("paypal_payment_intents")
        .select("status");
      for (const row of (agg ?? []) as any[]) {
        if (row.status in counts) (counts as any)[row.status]++;
      }

      return json({
        ok: true,
        counts,
        intents: (intents ?? []).map((r) => ({ ...r, user_email: emailMap[r.user_id] ?? null })),
      });
    }

    // ---- REPROCESS ----
    if (action === "reprocess") {
      const orderId = (body.orderId as string)?.trim();
      if (!orderId) return json({ error: "orderId required" }, 400);

      const { data: intent } = await admin
        .from("paypal_payment_intents")
        .select("user_id, credited, status, amount_usd")
        .eq("paypal_order_id", orderId)
        .maybeSingle();
      if (!intent) return json({ error: "Intent not found" }, 404);
      if (intent.credited) {
        return json({ ok: true, already_credited: true, message: "Already credited" });
      }

      const accessToken = await getAccessToken();

      // Fetch order state from PayPal first (non-destructive)
      const fetchRes = await fetch(`${PAYPAL_BASE}/v2/checkout/orders/${orderId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const fetchJson = await fetchRes.json().catch(() => ({}));
      let orderData = fetchJson;

      // If order is APPROVED but not yet captured, attempt capture
      if (orderData?.status === "APPROVED") {
        const capRes = await fetch(`${PAYPAL_BASE}/v2/checkout/orders/${orderId}/capture`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
            "PayPal-Request-Id": `c7-cap-${orderId}`,
          },
        });
        const capJson = await capRes.json().catch(() => ({}));
        if (capRes.ok || capJson?.details?.[0]?.issue === "ORDER_ALREADY_CAPTURED") {
          orderData = capRes.ok ? capJson : (await fetch(`${PAYPAL_BASE}/v2/checkout/orders/${orderId}`, {
            headers: { Authorization: `Bearer ${accessToken}` },
          }).then((r) => r.json()).catch(() => orderData));
        } else {
          await admin.rpc("mark_paypal_intent_failed", {
            p_order_id: orderId,
            p_reason: capJson?.message || `capture failed (${capRes.status})`,
          });
          await admin.from("audit_logs").insert({
            user_id: callerId,
            event_type: "paypal_admin_reprocess_failed",
            event_details: { orderId, response: capJson, target_user: intent.user_id },
            source: "admin_panel",
          });
          return json({ error: "Capture failed", paypal: capJson }, 400);
        }
      }

      const purchaseUnit = orderData?.purchase_units?.[0];
      const capture = purchaseUnit?.payments?.captures?.[0];
      const captureStatus = capture?.status;
      const amountUsd = Number(capture?.amount?.value ?? 0);
      const captureId = capture?.id ?? null;

      if (orderData?.status !== "COMPLETED" || captureStatus !== "COMPLETED" || amountUsd <= 0) {
        await admin.rpc("mark_paypal_intent_failed", {
          p_order_id: orderId,
          p_reason: `paypal status=${orderData?.status} captureStatus=${captureStatus}`,
        });
        return json({
          ok: false,
          message: "Order not in COMPLETED state on PayPal",
          paypal_status: orderData?.status,
          capture_status: captureStatus,
        });
      }

      const { data: result, error: rpcErr } = await admin.rpc("record_paypal_capture", {
        p_user_id: intent.user_id,
        p_order_id: orderId,
        p_amount_usd: amountUsd,
        p_capture_id: captureId,
      });
      if (rpcErr) return json({ error: "Credit failed", details: rpcErr.message }, 500);

      const r = result as { already_credited: boolean; credited: number; balance: number } | null;
      await admin.from("audit_logs").insert({
        user_id: callerId,
        event_type: "paypal_admin_reprocess_success",
        event_details: {
          orderId,
          captureId,
          amountUsd,
          target_user: intent.user_id,
          already_credited: r?.already_credited,
        },
        amount: r?.credited ?? amountUsd,
        source: "admin_panel",
      });

      return json({
        ok: true,
        credited: r?.credited ?? amountUsd,
        balance: r?.balance ?? null,
        already_credited: !!r?.already_credited,
      });
    }

    // ---- MARK FAILED (manual close-out) ----
    if (action === "mark_failed") {
      const orderId = (body.orderId as string)?.trim();
      const reason = (body.reason as string)?.trim() || "manually marked by admin";
      if (!orderId) return json({ error: "orderId required" }, 400);

      const { error } = await admin.rpc("mark_paypal_intent_failed", {
        p_order_id: orderId,
        p_reason: reason,
      });
      if (error) return json({ error: error.message }, 500);

      await admin.from("audit_logs").insert({
        user_id: callerId,
        event_type: "paypal_admin_mark_failed",
        event_details: { orderId, reason },
        source: "admin_panel",
      });
      return json({ ok: true });
    }

    return json({ error: `unknown action: ${action}` }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
