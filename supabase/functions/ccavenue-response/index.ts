import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { createHash, createDecipheriv } from "node:crypto";
import { Buffer } from "node:buffer";
import { qualifyReferralAndNotify } from "../_shared/qualify-referral-and-notify.ts";

const WORKING_KEY = Deno.env.get("CCAVENUE_ENCRYPTION_KEY")!;
const RETURN_PAGE = "https://dreamx-flux-dapp-45604.lovable.app/dtx/deposit/return";
const IV = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

function ccaDecrypt(hexCipher: string): string {
  const key = createHash("md5").update(WORKING_KEY).digest();
  const decipher = createDecipheriv("aes-128-cbc", key, IV);
  const dec = Buffer.concat([decipher.update(Buffer.from(hexCipher, "hex")), decipher.final()]);
  return dec.toString("utf8");
}

function parseQS(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  s.split("&").forEach((p) => {
    const i = p.indexOf("=");
    if (i < 0) return;
    out[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1));
  });
  return out;
}

function redirect(status: string, orderId?: string, msg?: string) {
  const u = new URL(RETURN_PAGE);
  u.searchParams.set("status", status);
  if (orderId) u.searchParams.set("order", orderId);
  if (msg) u.searchParams.set("msg", msg);
  return new Response(null, { status: 302, headers: { Location: u.toString() } });
}

Deno.serve(async (req) => {
  try {
    let encResp = "";
    if (req.method === "POST") {
      const ct = req.headers.get("content-type") || "";
      if (ct.includes("application/x-www-form-urlencoded")) {
        const form = await req.formData();
        encResp = String(form.get("encResp") || "");
      } else {
        const body = await req.text();
        encResp = parseQS(body).encResp || "";
      }
    } else {
      encResp = new URL(req.url).searchParams.get("encResp") || "";
    }
    if (!encResp) return redirect("error", undefined, "Missing response");

    const decrypted = ccaDecrypt(encResp);
    const data = parseQS(decrypted);
    const orderId = data.order_id;
    const orderStatus = data.order_status; // 'Success' | 'Failure' | 'Aborted'
    const amount = Number(data.amount);
    // NOTE: data.merchant_param1 is intentionally ignored — we trust the DB-stored user_id only.
    const trackingId = data.tracking_id;

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // DB-authoritative: NEVER trust user_id / amount / currency from the gateway payload.
    // Look them up from the pending order row we created at intent time.
    const { data: existing } = await admin
      .from("ccavenue_orders")
      .select("status,user_id,amount,currency")
      .eq("order_id", orderId)
      .maybeSingle();

    if (!existing) return redirect("error", orderId, "Unknown order");
    if (existing.status === "success") return redirect("success", orderId);

    const dbAmount = Number(existing.amount);
    const gwAmount = Number(amount);
    // Reject tampered amount (tolerate 1 paisa rounding).
    if (orderStatus === "Success" && Math.abs(dbAmount - gwAmount) > 0.01) {
      await admin.from("audit_logs").insert({
        user_id: existing.user_id,
        event_type: "ccavenue_amount_mismatch",
        event_details: { orderId, trackingId, db_amount: dbAmount, gw_amount: gwAmount },
        amount: dbAmount,
        source: "ccavenue",
      });
      await admin.from("ccavenue_orders").update({
        status: "failed",
        tracking_id: trackingId,
        response_data: data,
        processed_at: new Date().toISOString(),
      }).eq("order_id", orderId);
      return redirect("failed", orderId, "Amount mismatch");
    }

    if (orderStatus !== "Success") {
      await admin.from("ccavenue_orders").update({
        status: orderStatus === "Aborted" ? "aborted" : "failed",
        tracking_id: trackingId,
        response_data: data,
        processed_at: new Date().toISOString(),
      }).eq("order_id", orderId);
      await admin.from("audit_logs").insert({
        user_id: existing.user_id,
        event_type: "ccavenue_payment_failed",
        event_details: { orderId, orderStatus, trackingId, gw_amount: gwAmount, db_amount: dbAmount, currency: existing.currency },
        amount: dbAmount,
        source: "ccavenue",
      });
      return redirect(orderStatus === "Aborted" ? "aborted" : "failed", orderId);
    }

    // Atomic claim + credit (single-flight; concurrent callbacks return credited=false).
    const { data: claim, error: claimErr } = await admin.rpc("ccavenue_claim_credit", {
      p_order_id: orderId,
      p_tracking_id: trackingId,
      p_response: data,
    });
    if (claimErr) {
      console.error("ccavenue_claim_credit failed", claimErr);
      return redirect("error", orderId, "Credit failed");
    }
    if (!claim?.credited) {
      // Already credited by another concurrent callback — idempotent success.
      return redirect("success", orderId);
    }

    await admin.from("audit_logs").insert({
      user_id: claim.user_id,
      event_type: "ccavenue_payment_success",
      event_details: { orderId, trackingId, amount: claim.amount, currency: claim.currency, usdtCredited: claim.usdt_amount },
      amount: claim.usdt_amount,
      source: "ccavenue",
    });

    await qualifyReferralAndNotify(claim.user_id);

    return redirect("success", orderId);
  } catch (e: any) {
    console.error("ccavenue-response error", e);
    return redirect("error", undefined, e?.message || "Internal error");
  }
});
