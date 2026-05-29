// One-shot admin-only retry: debits user wallet, creates crypto_withdrawals row,
// broadcasts TRC20 USDT via resolveTronHotWalletPk (verified to TUfGd...).
// Auth: admin JWT + x-admin-pin-session.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { broadcastTrc20Usdt, getTronBalances, isValidTronAddress, resolveTronHotWalletPk } from "../_shared/tron-broadcast.ts";

const EXPECTED_HOT = "TUfGdNiecwpiAiwDS61oAKUBwZ9w6Y1H3z";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-admin-pin-session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(b: unknown, s = 200) {
  return new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
  const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

  const userClient = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } } });
  const { data: u, error: ue } = await userClient.auth.getUser(auth.slice(7));
  if (ue || !u?.user) return json({ error: "Unauthorized" }, 401);
  const callerId = u.user.id;

  const admin = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } });
  const { data: isAdmin } = await admin.rpc("has_role", { _user_id: callerId, _role: "admin" });
  if (!isAdmin) return json({ error: "Admin role required" }, 403);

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

  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  // Rebroadcast mode: existing pending row, no debit, no new row
  const rebroadcast_id = body.withdrawal_id ? String(body.withdrawal_id) : null;
  let withdrawal: any;
  let user_id: string;
  let to_address: string;
  let amount: number;
  let fee: number;
  let netAmount: number;

  if (rebroadcast_id) {
    const { data: row, error: rErr } = await admin.from("crypto_withdrawals").select("*").eq("id", rebroadcast_id).maybeSingle();
    if (rErr || !row) return json({ error: "withdrawal not found" }, 404);
    if (!["pending","processing"].includes(row.status)) return json({ error: `cannot retry status=${row.status}` }, 400);
    withdrawal = row;
    user_id = row.user_id;
    to_address = row.to_address;
    amount = Number(row.amount);
    fee = Number(row.fee);
    netAmount = +(amount - fee).toFixed(6);
    if (!isValidTronAddress(to_address)) return json({ error: "stored address invalid" }, 400);
    await admin.from("crypto_withdrawals").update({ status: "processing", review_note: `Admin rebroadcast by ${callerId.slice(0,8)}…` }).eq("id", withdrawal.id);
  } else {
    user_id = String(body.user_id ?? "");
    to_address = String(body.to_address ?? "");
    amount = Number(body.amount);
    fee = Number(body.fee ?? 1.055);
    if (!UUID_RE.test(user_id)) return json({ error: "Invalid user_id" }, 400);
    if (!isValidTronAddress(to_address)) return json({ error: "Invalid TRC20 address" }, 400);
    if (!(amount > 0)) return json({ error: "Invalid amount" }, 400);
    netAmount = +(amount - fee).toFixed(6);
    if (netAmount <= 0) return json({ error: "Net amount <= 0" }, 400);

    const { error: debitErr } = await admin.rpc("update_casino_balance", {
      p_user_id: user_id, p_amount: -amount, p_type: "withdrawal",
      p_description: `[admin-retry] TRC20 withdrawal ${netAmount} USDT to ${to_address.slice(0,8)}…`,
    });
    if (debitErr) return json({ error: `debit failed: ${debitErr.message}` }, 400);

    const { data: row, error: wErr } = await admin.from("crypto_withdrawals").insert({
      user_id, chain: "TRC20", to_address, amount, fee,
      status: "processing", review_note: `Admin retry by ${callerId.slice(0,8)}…`,
    }).select().single();
    if (wErr) {
      await admin.rpc("update_casino_balance", {
        p_user_id: user_id, p_amount: amount, p_type: "withdrawal_refund",
        p_description: "Refund: row create failed",
      });
      return json({ error: `row create failed: ${wErr.message}` }, 500);
    }
    withdrawal = row;
  }

  // Resolve PK
  let pk = ""; let hotAddr = "";
  try {
    const r = await resolveTronHotWalletPk(admin, { expectedAddress: EXPECTED_HOT });
    pk = r.pk; hotAddr = r.address;
  } catch (e) {
    await admin.from("crypto_withdrawals").update({
      status: "pending", review_note: `Retry: PK resolve failed: ${(e as Error).message}`,
    }).eq("id", withdrawal.id);
    return json({ error: "hot wallet PK unavailable", withdrawal_id: withdrawal.id }, 500);
  }

  // Gas check
  try {
    const { usdt, trx } = await getTronBalances(hotAddr);
    if (usdt < netAmount || trx < 35) {
      const reason = usdt < netAmount ? `USDT short (${usdt} < ${netAmount})` : `TRX gas low (${trx} < 35)`;
      await admin.from("crypto_withdrawals").update({
        status: "pending", review_note: `Retry blocked: ${reason}`,
      }).eq("id", withdrawal.id);
      return json({ error: reason, withdrawal_id: withdrawal.id }, 400);
    }
  } catch (e) {
    console.error("balance check failed", e);
  }

  // Broadcast with 3x retry
  let txHash = "";
  try {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const r = await broadcastTrc20Usdt({ privateKeyHex: pk, toAddress: to_address, amountUsdt: netAmount });
        txHash = r.txid;
        break;
      } catch (re) {
        console.error(`[admin-retry] broadcast attempt ${attempt} failed:`, re);
        if (attempt === 3) throw re;
        await new Promise(r => setTimeout(r, 2000 * attempt));
      }
    }
  } catch (e) {
    const msg = (e as Error).message;
    await admin.from("crypto_withdrawals").update({
      status: "pending", review_note: `Broadcast failed: ${msg}`.slice(0, 500),
    }).eq("id", withdrawal.id);
    return json({ error: `broadcast failed: ${msg}`, withdrawal_id: withdrawal.id }, 500);
  }

  // Poll on-chain receipt (~60s) before claiming success. A broadcast can succeed
  // and still REVERT (e.g. OUT_OF_ENERGY) — we must verify receipt.result === "SUCCESS".
  const apiKey = Deno.env.get("TRONGRID_API_KEY") ?? "";
  const tHeaders: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) tHeaders["TRON-PRO-API-KEY"] = apiKey;
  let receiptResult: string | null = null;
  let onChain = false;
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 3000));
    try {
      const info = await fetch("https://api.trongrid.io/wallet/gettransactioninfobyid", {
        method: "POST", headers: tHeaders, body: JSON.stringify({ value: txHash }),
      }).then(r => r.json());
      if (info?.id && info?.blockNumber) {
        receiptResult = info.receipt?.result ?? "SUCCESS";
        onChain = true;
        break;
      }
    } catch { /* keep polling */ }
  }

  if (onChain && receiptResult !== "SUCCESS") {
    // Reverted on-chain → refund the user and mark rejected.
    await admin.rpc("update_casino_balance", {
      p_user_id: user_id, p_amount: amount, p_type: "withdrawal_refund",
      p_reference_id: withdrawal.id,
      p_description: `Refund: TX ${txHash.slice(0,10)}... reverted on-chain (${receiptResult})`,
    });
    await admin.from("crypto_withdrawals").update({
      status: "rejected", tx_hash: txHash, processed_at: new Date().toISOString(),
      reviewed_by: callerId,
      review_note: `On-chain ${receiptResult}. Refunded ${amount} USDT.`.slice(0, 500),
    }).eq("id", withdrawal.id);
    await admin.rpc("log_audit_event", {
      _user_id: user_id,
      _event_type: "admin_retry_withdrawal_reverted",
      _event_details: { withdrawal_id: withdrawal.id, tx_hash: txHash, receipt: receiptResult, refunded: amount },
    });
    return json({
      success: false, withdrawal_id: withdrawal.id, tx_hash: txHash,
      status: "rejected", receipt: receiptResult, refunded: amount,
      error: `Transaction reverted on-chain (${receiptResult}). User refunded.`,
    }, 200);
  }

  if (!onChain) {
    // Broadcast confirmed but not yet in a block after 60s — leave pending for manual verify.
    await admin.from("crypto_withdrawals").update({
      status: "pending", tx_hash: txHash, reviewed_by: callerId,
      review_note: `Broadcast sent (tx: ${txHash}) but not confirmed within 60s. Verify on Tronscan.`.slice(0,500),
    }).eq("id", withdrawal.id);
    return json({
      success: true, withdrawal_id: withdrawal.id, tx_hash: txHash,
      status: "pending", message: "Awaiting on-chain confirmation",
    });
  }

  await admin.from("crypto_withdrawals").update({
    status: "completed", tx_hash: txHash, processed_at: new Date().toISOString(),
    reviewed_by: callerId,
  }).eq("id", withdrawal.id);

  await admin.rpc("log_audit_event", {
    _user_id: user_id,
    _event_type: "admin_retry_withdrawal_broadcast",
    _event_details: { withdrawal_id: withdrawal.id, tx_hash: txHash, amount, net_amount: netAmount, to_address, hot_wallet: hotAddr },
  });

  return json({ success: true, withdrawal_id: withdrawal.id, tx_code: withdrawal.tx_code, tx_hash: txHash, hot_wallet: hotAddr });
});
