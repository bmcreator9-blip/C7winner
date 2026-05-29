// Admin UPI deposit approve/reject. After successful credit, fires the
// deposit_credited email + attempts referral qualification (which itself
// triggers referral_reward / referral_welcome emails when threshold met).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { qualifyReferralAndNotify } from "../_shared/qualify-referral-and-notify.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return json({ error: "Missing auth" }, 401);
    }

    // Caller-scoped client — enforces has_role check inside RPC.
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    // Identify caller & require valid admin PIN session (second factor),
    // mirroring admin-payouts. Compromised JWT alone must not credit money.
    const { data: u, error: uErr } = await userClient.auth.getUser(authHeader.slice(7));
    if (uErr || !u?.user) return json({ error: "Unauthorized" }, 401);
    const callerId = u.user.id;

    const adminBoot = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const { data: isAdmin } = await adminBoot.rpc("has_role", { _user_id: callerId, _role: "admin" });
    if (!isAdmin) return json({ error: "Admin role required" }, 403);

    const pinToken = req.headers.get("x-admin-pin-session");
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!pinToken || !UUID_RE.test(pinToken)) {
      return json({ error: "Admin PIN session required" }, 401);
    }
    const { data: pinSession } = await adminBoot
      .from("admin_pin_sessions")
      .select("user_id, expires_at, created_at")
      .eq("token", pinToken)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (!pinSession || pinSession.user_id !== callerId) {
      return json({ error: "PIN session invalid" }, 401);
    }
    if (Date.now() - new Date(pinSession.created_at).getTime() > 5 * 60_000) {
      return json({ error: "pin_stale", message: "Admin PIN session stale — re-enter PIN" }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const { deposit_id, action, usdt_amount = null, note = null } = body ?? {};
    if (!deposit_id || !["approve", "reject"].includes(action)) {
      return json({ error: "deposit_id and action ('approve'|'reject') required" }, 400);
    }


    const { data, error } = await userClient.rpc("admin_credit_upi_deposit", {
      p_deposit_id: deposit_id,
      p_action: action,
      p_usdt_amount: usdt_amount,
      p_note: note,
    });
    if (error) return json({ error: error.message }, 400);

    const result = data as any;
    // If approved + actually credited, fire deposit email + referral qualification
    if (action === "approve" && result?.success && result?.status === "credited" && result?.user_id) {
      const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
      const userId = result.user_id as string;
      const amount = Number(result.amount_usdt);

      // Resolve email + send deposit_credited notification (fire-and-forget)
      (async () => {
        try {
          const { data: u } = await admin.auth.admin.getUserById(userId);
          const email = u?.user?.email || "";
          await fetch(`${SUPABASE_URL}/functions/v1/notify-event`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${SERVICE_ROLE}`,
              "x-internal-secret": SERVICE_ROLE,
            },
            body: JSON.stringify({
              user_id: userId,
              event: "deposit_credited",
              email,
              data: { amount, currency: "USDT", method: "UPI" },
            }),
          });
        } catch (e) {
          console.error("[admin-credit-upi] notify-event failed", e);
        }
      })();

      // Referral qualification (idempotent)
      (async () => {
        try {
          await qualifyReferralAndNotify(userId);
        } catch (e) {
          console.error("[admin-credit-upi] qualifyReferral failed", e);
        }
      })();
    }

    return json(result ?? { success: true });
  } catch (e) {
    console.error("admin-credit-upi error", e);
    return json({ error: (e as Error).message }, 500);
  }
});

function json(b: unknown, status = 200) {
  return new Response(JSON.stringify(b), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
