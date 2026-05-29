// Submit a PayPal / UPI / Bank withdrawal request.
// Verifies email OTP (and optional security PIN) before debiting the wallet.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;

async function sha256Hex(input: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const auth = req.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const token = auth.slice(7);

    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false },
    });
    const { data: u, error: uErr } = await userClient.auth.getUser(token);
    if (uErr || !u?.user) return json({ error: "Unauthorized" }, 401);
    const userId = u.user.id;
    const userEmail = (u.user.email ?? "").toLowerCase();

    const body = await req.json().catch(() => ({}));
    const method = String(body.method ?? "");
    const amount = Number(body.amount);
    const destination = body.destination ?? {};
    const otpCode = String(body.otp_code ?? "").trim();
    const pin = body.pin ? String(body.pin).trim() : null;

    if (!["paypal", "upi", "bank"].includes(method)) return json({ error: "Invalid method" }, 400);
    if (!Number.isFinite(amount) || amount <= 0) return json({ error: "Invalid amount" }, 400);
    if (!/^\d{6}$/.test(otpCode)) return json({ error: "Email OTP required" }, 400);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    // Per-user rate limit: 5 submissions / 60 min
    const { data: rlOk } = await admin.rpc("check_rate_limit", {
      _user_id: userId,
      _action_type: "payout_submit",
      _max_attempts: 5,
      _window_minutes: 60,
    });
    if (rlOk === false) return json({ error: "Too many withdrawal attempts. Try later." }, 429);

    // Verify email OTP — atomic CAS to prevent TOCTOU brute-force across concurrent requests.
    const codeHash = await sha256Hex(otpCode);
    const { data: otp } = await admin
      .from("email_otps")
      .select("id, code_hash, expires_at, attempts, consumed_at")
      .eq("email", userEmail)
      .is("consumed_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!otp) return json({ error: "OTP expired or not requested" }, 400);
    if (otp.attempts >= 5) {
      await admin.from("email_otps").update({ consumed_at: new Date().toISOString() }).eq("id", otp.id);
      return json({ error: "Too many OTP attempts" }, 429);
    }

    if (otp.code_hash !== codeHash) {
      // Atomic increment: only succeeds if attempts is still the value we read AND below cap.
      const { data: bumped } = await admin
        .from("email_otps")
        .update({ attempts: otp.attempts + 1 })
        .eq("id", otp.id)
        .eq("attempts", otp.attempts)
        .is("consumed_at", null)
        .lt("attempts", 5)
        .select("id, attempts")
        .maybeSingle();
      if (!bumped) {
        // Lost the race — another concurrent request already bumped or exhausted the counter.
        return json({ error: "Too many OTP attempts" }, 429);
      }
      if (bumped.attempts >= 5) {
        await admin.from("email_otps").update({ consumed_at: new Date().toISOString() }).eq("id", otp.id);
      }
      return json({ error: "Invalid OTP" }, 400);
    }

    // Atomic consume: only one concurrent request may claim the OTP.
    const { data: consumed } = await admin
      .from("email_otps")
      .update({ consumed_at: new Date().toISOString() })
      .eq("id", otp.id)
      .is("consumed_at", null)
      .select("id")
      .maybeSingle();
    if (!consumed) return json({ error: "OTP already used" }, 400);

    // Optional 2FA PIN check if user has it enabled
    const { data: prof } = await admin
      .from("profiles").select("two_factor_enabled").eq("id", userId).maybeSingle();
    if (prof?.two_factor_enabled) {
      if (!pin) return json({ error: "Security PIN required" }, 400);
      const { data: pinRes, error: pinErr } = await admin.functions.invoke("verify-two-factor-pin", {
        body: { pin },
        headers: { Authorization: auth },
      });
      if (pinErr || !pinRes?.success) {
        return json({ error: pinRes?.error ?? "Invalid PIN" }, 400);
      }
    }

    // Create the payout request (debits wallet atomically)
    const { data: result, error: rpcErr } = await admin.rpc("create_payout_request", {
      p_user_id: userId,
      p_method: method,
      p_amount_usd: amount,
      p_destination: destination,
    });
    if (rpcErr) return json({ error: rpcErr.message }, 400);

    // Fire-and-forget user notification
    fetch(`${SUPABASE_URL}/functions/v1/notify-event`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${SERVICE_ROLE}` },
      body: JSON.stringify({
        user_id: userId,
        event: "withdrawal_submitted",
        data: { amount, currency: "USDT", method, status: "pending" },
      }),
    }).catch((e) => console.error("notify-event failed", e));

    return json({ ok: true, ...((result as Record<string, unknown>) ?? {}) });
  } catch (e) {
    console.error("submit-payout-request error", e);
    return json({ error: e instanceof Error ? e.message : "Internal error" }, 500);
  }
});
