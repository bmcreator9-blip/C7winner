import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { z } from "https://esm.sh/zod@3.23.8";
import { createStripeClient, type StripeEnv } from "../_shared/stripe.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// SERVER-AUTHORITATIVE pack catalog — UI values are not trusted.
// Keep in sync with src/pages/dtx/DtxCoinPacksPage.tsx PACKS array.
const PACK_CATALOG: Record<string, { amount: number; bonusPercent: number; label: string }> = {
  starter: { amount: 10,  bonusPercent: 0,  label: "Starter Pack" },
  player:  { amount: 50,  bonusPercent: 5,  label: "Player Pack" },
  high:    { amount: 100, bonusPercent: 10, label: "High Roller" },
  whale:   { amount: 500, bonusPercent: 15, label: "Whale Pack" },
};

const BodySchema = z.object({
  amount: z.number().positive().max(100_000).optional(),
  pack_id: z.string().optional(),
  returnUrl: z.string().url().optional(),
});

function pickStripeEnv(): StripeEnv {
  return Deno.env.get("STRIPE_LIVE_API_KEY") ? "live" : "sandbox";
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await admin.auth.getUser(token);
    if (userErr || !userData?.user) return json({ error: "Unauthorized" }, 401);
    const userId = userData.user.id;
    const email = userData.user.email ?? undefined;
    if (!email) return json({ error: "Email required on account" }, 400);

    const parsed = BodySchema.safeParse(await req.json());
    if (!parsed.success) return json({ error: "Invalid request" }, 400);

    // Resolve amount + bonus from server catalog (preferred) or raw amount.
    let amountUsd: number;
    let bonusPercent = 0;
    let packId: string | null = null;
    let label = "Casino balance top-up";
    if (parsed.data.pack_id) {
      const pack = PACK_CATALOG[parsed.data.pack_id];
      if (!pack) return json({ error: "Unknown pack" }, 400);
      packId = parsed.data.pack_id;
      amountUsd = pack.amount;
      bonusPercent = pack.bonusPercent;
      label = pack.label;
    } else if (parsed.data.amount) {
      amountUsd = Math.round(parsed.data.amount * 100) / 100;
    } else {
      return json({ error: "amount or pack_id required" }, 400);
    }
    const bonusAmount = Math.round(amountUsd * bonusPercent) / 100;

    const { data: cfg } = await admin
      .from("admin_casino_config")
      .select("min_deposit, max_deposit, maintenance_mode")
      .eq("id", "default")
      .maybeSingle();
    if (cfg?.maintenance_mode) return json({ error: "Maintenance mode" }, 503);
    const minD = Number(cfg?.min_deposit ?? 10);
    const maxD = Number(cfg?.max_deposit ?? 100000);
    if (amountUsd < minD || amountUsd > maxD) {
      return json({ error: `Amount must be between $${minD} and $${maxD}` }, 400);
    }

    const { data: rlOk } = await admin.rpc("check_rate_limit", {
      _user_id: userId,
      _action_type: "fiat_topup_create",
      _max_attempts: 5,
      _window_minutes: 10,
    });
    if (rlOk === false) return json({ error: "Too many attempts. Try again later." }, 429);

    const env = pickStripeEnv();
    const stripe = createStripeClient(env);

    const { data: topup, error: insertErr } = await admin
      .from("fiat_topups")
      .insert({
        user_id: userId,
        amount_usd: amountUsd,
        pack_id: packId,
        bonus_percent: bonusPercent,
        bonus_amount: bonusAmount,
        provider: "stripe",
        status: "pending",
      })
      .select("id")
      .single();
    if (insertErr || !topup) return json({ error: "Failed to create top-up" }, 500);

    const BASE_URL = Deno.env.get("SITE_URL") ?? "https://dreamcoin74.com";
    let returnUrl = `${BASE_URL}/dtx/wallet?topup=success&session_id={CHECKOUT_SESSION_ID}`;
    if (parsed.data.returnUrl) {
      try {
        const candidate = new URL(parsed.data.returnUrl);
        const allowed = new URL(BASE_URL);
        if (candidate.host === allowed.host && candidate.protocol === "https:") {
          returnUrl = parsed.data.returnUrl;
        }
      } catch (_) { /* ignore */ }
    }

    const description = bonusPercent > 0
      ? `Add $${amountUsd.toFixed(2)} + $${bonusAmount.toFixed(2)} bonus (${bonusPercent}%) to your wallet`
      : `Add $${amountUsd.toFixed(2)} to your casino wallet`;

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      ui_mode: "embedded_page",
      customer_email: email,
      client_reference_id: topup.id,
      line_items: [{
        price_data: {
          currency: "usd",
          product_data: { name: label, description },
          unit_amount: Math.round(amountUsd * 100),
        },
        quantity: 1,
      }],
      managed_payments: { enabled: true },
      metadata: {
        topup_id: topup.id,
        user_id: userId,
        kind: "fiat_topup",
        pack_id: packId ?? "",
        bonus_percent: String(bonusPercent),
      },
      return_url: returnUrl,
    });

    await admin
      .from("fiat_topups")
      .update({ stripe_session_id: session.id })
      .eq("id", topup.id);

    return json({
      clientSecret: session.client_secret,
      session_id: session.id,
      amount_usd: amountUsd,
      bonus_amount: bonusAmount,
      env,
    });
  } catch (e) {
    console.error("create-fiat-topup error", e);
    return json({ error: e instanceof Error ? e.message : "Internal error" }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
