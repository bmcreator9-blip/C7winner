// Admin queue for fiat (PayPal/UPI/Bank) and crypto withdrawals.
// Actions: list, resolve (approve/complete/reject for fiat),
// crypto_resolve (force-complete/fail for crypto_withdrawals).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;

function json(b: unknown, s = 200) {
  return new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

  const userClient = createClient(SUPABASE_URL, ANON, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: u, error: uErr } = await userClient.auth.getUser(auth.slice(7));
  if (uErr || !u?.user) return json({ error: "Unauthorized" }, 401);
  const callerId = u.user.id;

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
  const { data: isAdmin } = await admin.rpc("has_role", { _user_id: callerId, _role: "admin" });
  if (!isAdmin) return json({ error: "Admin role required" }, 403);

  // Require valid admin PIN session (second factor)
  const pinToken = req.headers.get("x-admin-pin-session");
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!pinToken || !UUID_RE.test(pinToken)) return json({ error: "Admin PIN session required" }, 401);
  const { data: pinSession } = await admin
    .from("admin_pin_sessions")
    .select("user_id, expires_at, created_at")
    .eq("token", pinToken)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (!pinSession || pinSession.user_id !== callerId) return json({ error: "PIN session invalid" }, 401);
  if (Date.now() - new Date(pinSession.created_at).getTime() > 5 * 60_000) {
    return json({ error: "pin_stale", message: "Admin PIN session stale — re-enter PIN" }, 401);
  }

  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const action = String(body.action ?? "list");

  try {
    if (action === "list") {
      const status = body.status as string | undefined;
      const method = body.method as string | undefined;
      const limit = Math.min(Math.max(Number(body.limit ?? 100), 1), 500);

      let q = admin
        .from("payout_requests")
        .select("id,user_id,method,amount_usd,fee_usd,net_usd,destination,status,tx_reference,flagged_reason,review_note,reviewed_by,processed_at,created_at,updated_at")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (status && status !== "all") q = q.eq("status", status);
      if (method && method !== "all") q = q.eq("method", method);
      const { data: rows, error } = await q;
      if (error) throw error;

      const userIds = Array.from(new Set((rows ?? []).map((r) => r.user_id)));
      let emails: Record<string, string | null> = {};
      let createdAt: Record<string, string> = {};
      if (userIds.length) {
        const { data: profs } = await admin.from("profiles")
          .select("id,email,created_at").in("id", userIds);
        for (const p of profs ?? []) {
          emails[p.id] = p.email ?? null;
          createdAt[p.id] = p.created_at;
        }
      }
      const intents = (rows ?? []).map((r) => ({
        ...r,
        user_email: emails[r.user_id] ?? null,
        user_created_at: createdAt[r.user_id] ?? null,
      }));

      // Counts
      const { data: countRows } = await admin
        .from("payout_requests").select("status").limit(2000);
      const counts: Record<string, number> = { pending: 0, processing: 0, completed: 0, rejected: 0, cancelled: 0 };
      for (const r of countRows ?? []) {
        if (counts[r.status] !== undefined) counts[r.status]++;
      }

      // Crypto withdrawals
      const { data: crypto } = await admin
        .from("crypto_withdrawals")
        .select("id,user_id,chain,to_address,amount,fee,net_amount,status,tx_hash,review_note,reviewed_by,processed_at,created_at,tx_code")
        .order("created_at", { ascending: false }).limit(limit);
      const cryptoUserIds = Array.from(new Set((crypto ?? []).map((c) => c.user_id)));
      const missing = cryptoUserIds.filter((id) => !emails[id]);
      if (missing.length) {
        const { data: profs } = await admin.from("profiles")
          .select("id,email").in("id", missing);
        for (const p of profs ?? []) emails[p.id] = p.email ?? null;
      }
      const cryptoOut = (crypto ?? []).map((c) => ({
        ...c,
        user_email: emails[c.user_id] ?? null,
      }));

      return json({ ok: true, counts, intents, crypto: cryptoOut });
    }

    if (action === "resolve") {
      const id = String(body.id ?? "");
      const sub = String(body.sub_action ?? "");
      const tx = body.tx_reference ? String(body.tx_reference) : null;
      const reason = body.reason ? String(body.reason) : null;
      if (!id || !sub) return json({ error: "id and sub_action required" }, 400);

      const { data: result, error } = await admin.rpc("admin_resolve_payout", {
        p_id: id, p_action: sub, p_tx_reference: tx, p_reason: reason,
      });
      if (error) throw error;
      return json({ ok: true, ...((result as Record<string, unknown>) ?? {}) });
    }

    if (action === "crypto_resolve") {
      const id = String(body.id ?? "");
      const txHash = body.tx_hash ? String(body.tx_hash) : null;
      const markFailed = !!body.mark_failed;
      const reason = body.reason ? String(body.reason) : null;
      if (!id) return json({ error: "id required" }, 400);

      // Use the existing admin_force_complete_withdrawal RPC, but call it
      // with the caller's auth header so auth.uid() resolves to admin.
      const userScoped = createClient(SUPABASE_URL, ANON, {
        global: { headers: { Authorization: auth } },
        auth: { persistSession: false },
      });
      const { data: result, error } = await userScoped.rpc("admin_force_complete_withdrawal", {
        p_withdrawal_id: id, p_tx_hash: txHash, p_mark_failed: markFailed, p_reason: reason,
      });
      if (error) throw error;
      return json({ ok: true, ...((result as Record<string, unknown>) ?? {}) });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error("admin-payouts error", e);
    return json({ error: e instanceof Error ? e.message : "Internal error" }, 500);
  }
});
