// Stripe webhook handler for Lovable built-in payments.
// Auto-registered endpoint: /functions/v1/payments-webhook?env=sandbox|live
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { type StripeEnv, verifyWebhook } from "../_shared/stripe.ts";

serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const rawEnv = new URL(req.url).searchParams.get("env");
  if (rawEnv !== "sandbox" && rawEnv !== "live") {
    return new Response(JSON.stringify({ received: true, ignored: "invalid env" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  const env: StripeEnv = rawEnv;

  let event;
  try {
    event = await verifyWebhook(req, env);
  } catch (err) {
    console.error("Signature verification failed", err);
    return new Response("Bad signature", { status: 400 });
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      const kind = session.metadata?.kind;
      if (kind === "fiat_topup") {
        await handleFiatTopup(admin, session);
      }
    }
    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("Webhook handler error", e);
    return new Response(JSON.stringify({ received: true, warning: String(e) }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
});

async function handleFiatTopup(
  admin: ReturnType<typeof createClient>,
  session: any,
) {
  const sessionId: string = session.id;
  if (session.payment_status !== "paid") {
    console.log("Skipping non-paid session", sessionId, session.payment_status);
    return;
  }

  const { data: row } = await admin
    .from("fiat_topups")
    .select("id, user_id, amount_usd, bonus_amount, bonus_percent, status")
    .eq("stripe_session_id", sessionId)
    .maybeSingle();

  if (!row) {
    console.error("fiat_topup not found for session", sessionId);
    return;
  }
  if (row.status === "credited") {
    console.log("Already credited (idempotent)", sessionId);
    return;
  }
  if (row.status !== "pending") {
    console.warn("Unexpected status, skipping", row.status);
    return;
  }

  const baseAmount = Number(row.amount_usd);
  const bonusAmount = Number(row.bonus_amount ?? 0);

  // 1. Credit the base deposit (idempotent on payment_id = topup.id).
  const { error: depErr } = await admin.rpc("rpc_process_deposit", {
    p_user_id: row.user_id,
    p_amount: baseAmount,
    p_payment_id: String(row.id),
    p_provider: "stripe",
    p_description: `Card top-up $${baseAmount.toFixed(2)}`,
  });
  if (depErr) {
    console.error("rpc_process_deposit failed", depErr);
    await admin.from("fiat_topups").update({ status: "failed" }).eq("id", row.id);
    return;
  }

  // 2. Credit the bonus as a separate ledger entry (idempotent on payment_id).
  if (bonusAmount > 0) {
    const { error: bonusErr } = await admin.rpc("rpc_process_deposit", {
      p_user_id: row.user_id,
      p_amount: bonusAmount,
      p_payment_id: `${row.id}_bonus`,
      p_provider: "stripe_bonus",
      p_description: `Pack bonus +$${bonusAmount.toFixed(2)} (${row.bonus_percent}%)`,
    });
    if (bonusErr) {
      // Bonus failure should not block the base deposit; surface for ops.
      console.error("bonus credit failed", bonusErr);
    }
  }

  const { data: w } = await admin
    .from("casino_wallets")
    .select("total_deposited")
    .eq("user_id", row.user_id)
    .eq("currency", "USDT")
    .maybeSingle();
  await admin
    .from("casino_wallets")
    .update({ total_deposited: Number(w?.total_deposited ?? 0) + baseAmount })
    .eq("user_id", row.user_id)
    .eq("currency", "USDT");

  await admin
    .from("fiat_topups")
    .update({
      status: "credited",
      credited_at: new Date().toISOString(),
      bonus_credited_at: bonusAmount > 0 ? new Date().toISOString() : null,
    })
    .eq("id", row.id);

  console.log("Credited fiat top-up", row.id, "user", row.user_id, "base", baseAmount, "bonus", bonusAmount);

  // Best-effort receipt email — silently no-op if email infra isn't deployed yet.
  try {
    const recipientEmail =
      session.customer_details?.email ??
      session.customer_email ??
      undefined;
    if (recipientEmail) {
      await admin.functions.invoke("send-transactional-email", {
        body: {
          templateName: "topup-receipt",
          recipientEmail,
          idempotencyKey: `topup-${row.id}`,
          templateData: {
            amount: Number(row.amount_usd).toFixed(2),
            topupId: row.id,
            sessionId,
          },
        },
      });
    }
  } catch (emailErr) {
    console.warn("Receipt email skipped", emailErr);
  }
}
