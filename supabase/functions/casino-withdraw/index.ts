import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { broadcastTrc20Usdt, isValidTronAddress, pkToTronAddress, getTronBalances, resolveTronHotWalletPk } from "../_shared/tron-broadcast.ts";
import { sendTelegramMessage } from "../_shared/telegram.ts";

const EXPECTED_HOT_WALLET = "TUfGdNiecwpiAiwDS61oAKUBwZ9w6Y1H3z";

// Send an admin Telegram alert (fire-and-forget).
async function alertAdminsTelegram(supabase: any, msg: string) {
  try {
    const { data: adminRoles } = await supabase.from("user_roles").select("user_id").eq("role", "admin");
    const adminIds = (adminRoles ?? []).map((r: any) => r.user_id);
    if (!adminIds.length) return;
    const { data: admins } = await supabase.from("profiles")
      .select("telegram_chat_id")
      .in("id", adminIds)
      .not("telegram_chat_id", "is", null)
      .eq("telegram_notifications_enabled", true);
    await Promise.all((admins ?? []).map((p: any) =>
      sendTelegramMessage(p.telegram_chat_id, msg).catch(() => {})
    ));
  } catch (e) { console.error("alertAdminsTelegram", e); }
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, idempotency-key, Idempotency-Key, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Max-Age": "86400",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) throw new Error("Unauthorized: missing auth token");
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    if (userError || !userData?.user?.id) throw new Error("Unauthorized: invalid token");
    const userId = userData.user.id;
    const { data: prof } = await supabase.from("profiles").select("account_status").eq("id", userId).single();
    if (prof && prof.account_status && prof.account_status !== "active") {
      throw new Error("Account suspended");
    }

    const body = await req.json();
    const { chain, to_address, amount } = body;
    const idemKey: string | null =
      req.headers.get("Idempotency-Key") ||
      req.headers.get("idempotency-key") ||
      (typeof body?.idempotency_key === "string" ? body.idempotency_key : null);

    // Validation — TRC20 USDT only (auto-broadcast).
    if (!chain || !to_address || !amount) throw new Error("Missing required fields");
    if (typeof amount !== "number" || amount <= 0) throw new Error("Invalid amount");
    if (amount < 10) throw new Error("Minimum withdrawal is 10 USDT");
    if (amount > 100000) throw new Error("Maximum withdrawal is 100,000 USDT");
    if (typeof to_address !== "string" || typeof chain !== "string") throw new Error("Invalid input");
    if (idemKey && (idemKey.length < 8 || idemKey.length > 128)) {
      throw new Error("Invalid idempotency key");
    }

    const endpoint = "casino-withdraw";
    const respond = async (statusCode: number, payload: Record<string, unknown>) => {
      if (idemKey) {
        await supabase.from("idempotency_keys").upsert(
          { user_id: userId, endpoint, key: idemKey, status_code: statusCode, response: payload },
          { onConflict: "user_id,endpoint,key", ignoreDuplicates: true },
        );
      }
      return new Response(JSON.stringify(payload), {
        status: statusCode,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    };

    // Replay short-circuit
    if (idemKey) {
      const { data: existing } = await supabase
        .from("idempotency_keys")
        .select("status_code, response")
        .eq("user_id", userId)
        .eq("endpoint", endpoint)
        .eq("key", idemKey)
        .maybeSingle();
      if (existing) {
        return new Response(JSON.stringify(existing.response), {
          status: existing.status_code,
          headers: { ...corsHeaders, "Content-Type": "application/json", "Idempotent-Replay": "true" },
        });
      }
    }

    const chainUpper = chain.toUpperCase();
    const isTronChain = ["TRX", "TRON", "TRC20", "USDT-TRC20"].includes(chainUpper) ||
      (chainUpper === "USDT" && to_address.startsWith("T"));
    if (!isTronChain) {
      throw new Error("Only TRC20 (USDT on Tron) withdrawals are supported");
    }
    if (!isValidTronAddress(to_address)) {
      throw new Error("Invalid TRON address");
    }

    // Fees
    const { data: feeCfg } = await supabase.rpc("get_public_fees");
    const flat = Number(feeCfg?.withdrawal_flat ?? 1);
    const pct = Number(feeCfg?.withdrawal_pct ?? 0);
    const fee = +(flat + amount * pct).toFixed(8);
    const netAmount = +(amount - fee).toFixed(8);
    if (netAmount <= 0) throw new Error("Amount too small after fee");

    // Rate limit
    const { data: rateLimitOk } = await supabase.rpc("check_rate_limit", {
      _user_id: userId,
      _action_type: "casino_withdrawal",
      _max_attempts: 5,
      _window_minutes: 60,
    });
    if (!rateLimitOk) throw new Error("Too many withdrawal requests. Try again later.");

    // Balance check
    const { data: wallet } = await supabase
      .from("casino_wallets")
      .select("balance")
      .eq("user_id", userId)
      .eq("currency", "USDT")
      .single();
    if (!wallet) throw new Error("Casino wallet not found");
    if (Number(wallet.balance) < amount) throw new Error("Insufficient balance");

    // ===== Manual-routing rules =====
    const manualReasons: string[] = [];

    // Rule 1: account < 7 days old AND no prior completed withdrawal → manual
    const { data: userInfo } = await supabase.auth.admin.getUserById(userId);
    const createdAt = userInfo?.user?.created_at ? new Date(userInfo.user.created_at).getTime() : 0;
    const ageMs = Date.now() - createdAt;
    const isNewUser = createdAt > 0 && ageMs < 7 * 24 * 60 * 60 * 1000;
    if (isNewUser) {
      const { count: priorCompleted } = await supabase
        .from("crypto_withdrawals")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("status", "completed");
      if (!priorCompleted) manualReasons.push("new account (<7d), first withdrawal");
    }

    // Rule 2: daily auto-withdrawal limit $500 (UTC). Sum of amounts already broadcast/processing today.
    const todayUtcStart = new Date();
    todayUtcStart.setUTCHours(0, 0, 0, 0);
    const { data: todayRows } = await supabase
      .from("crypto_withdrawals")
      .select("amount,status")
      .eq("user_id", userId)
      .gte("created_at", todayUtcStart.toISOString())
      .in("status", ["completed", "processing"]);
    const todaySum = (todayRows ?? []).reduce((s, r) => s + Number(r.amount || 0), 0);
    if (todaySum + amount > 500) {
      manualReasons.push(`daily auto-limit exceeded ($${todaySum.toFixed(2)} + $${amount} > $500)`);
    }

    // Rule 3: 3+ withdrawals in last 1h → manual + admin alert
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count: lastHourCount } = await supabase
      .from("crypto_withdrawals")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("created_at", oneHourAgo)
      .neq("status", "failed");
    const suspicious = (lastHourCount ?? 0) >= 3;
    if (suspicious) manualReasons.push(`suspicious: ${lastHourCount} withdrawals in past hour`);

    const goManual = manualReasons.length > 0;

    // Debit wallet first (atomic via RPC); refund on broadcast failure or manual reject.
    const { error: debitError } = await supabase.rpc("update_casino_balance", {
      p_user_id: userId,
      p_amount: -amount,
      p_type: "withdrawal",
      p_description: `TRC20 withdrawal ${netAmount} USDT to ${to_address.slice(0, 8)}…`,
    });
    if (debitError) throw debitError;

    // Create row — 'pending' for manual review, 'processing' for auto-broadcast
    const initialStatus = goManual ? "pending" : "processing";
    const { data: withdrawal, error: wErr } = await supabase
      .from("crypto_withdrawals")
      .insert({
        user_id: userId,
        chain: "TRC20",
        to_address,
        amount,
        fee,
        status: initialStatus,
        review_note: goManual ? `Auto-routed to manual: ${manualReasons.join("; ")}` : null,
      })
      .select()
      .single();
    if (wErr) {
      // refund
      await supabase.rpc("update_casino_balance", {
        p_user_id: userId, p_amount: amount, p_type: "withdrawal_refund",
        p_description: "Refund: withdrawal row create failed",
      });
      throw wErr;
    }

    // ===== Manual route: skip broadcast, alert admins, notify user =====
    if (goManual) {
      await supabase.rpc("log_audit_event", {
        _user_id: userId,
        _event_type: "casino_withdrawal_manual_review",
        _event_details: {
          withdrawal_id: withdrawal.id, amount, reasons: manualReasons,
          to_address: to_address.slice(0, 12) + "...",
        },
      });

      // User email — pending review
      fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-event`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
        },
        body: JSON.stringify({
          user_id: userId,
          event: "withdrawal_submitted",
          data: {
            amount, net_amount: netAmount, currency: "USDT", chain: "TRC20",
            to_address, status: "pending", tx_code: withdrawal.tx_code,
            review_reason: manualReasons.join("; "),
          },
        }),
      }).catch((e) => console.error("notify-event failed", e));

      // Admin Telegram alert (suspicious gets louder header)
      try {
        const { data: adminRoles } = await supabase
          .from("user_roles").select("user_id").eq("role", "admin");
        const adminIds = (adminRoles ?? []).map((r: any) => r.user_id);
        if (adminIds.length) {
          const { data: adminProfiles } = await supabase
            .from("profiles")
            .select("telegram_chat_id, telegram_notifications_enabled")
            .in("id", adminIds)
            .not("telegram_chat_id", "is", null)
            .eq("telegram_notifications_enabled", true);
          const header = suspicious ? "🚨 <b>SUSPICIOUS WITHDRAWAL</b>" : "📤 <b>Manual Withdrawal Review</b>";
          const msg =
            `${header}\n\nUser: <code>${userId.slice(0, 8)}…</code>\n` +
            `Amount: <b>$${amount} USDT</b> (net $${netAmount})\n` +
            `To: <code>${to_address}</code>\n` +
            `Tx code: <code>${withdrawal.tx_code}</code>\n` +
            `Reasons:\n• ${manualReasons.map((r) => r.replace(/[<>&]/g, "")).join("\n• ")}`;
          for (const p of adminProfiles ?? []) {
            if (!p.telegram_chat_id) continue;
            await sendTelegramMessage(p.telegram_chat_id, msg, {}, "casino-withdraw").catch(() => {});
          }

        }
      } catch (e) {
        console.error("admin telegram alert failed", e);
      }

      return await respond(200, {
        success: true,
        withdrawal_id: withdrawal.id,
        status: "pending",
        net_amount: netAmount,
        review_reasons: manualReasons,
        message: "Withdrawal queued for manual review",
      });
    }

    // ---- Auto-broadcast on-chain ----
    let pk = "";
    let hotAddr = "";
    try {
      const resolved = await resolveTronHotWalletPk(supabase, { expectedAddress: EXPECTED_HOT_WALLET });
      pk = resolved.pk;
      hotAddr = resolved.address;
      console.log("[casino-withdraw] hot wallet:", hotAddr, "source:", resolved.source);
    } catch (keyErr) {
      const note = `Auto-broadcast unavailable: ${(keyErr as Error).message}. Manual payout required.`;
      await supabase.from("crypto_withdrawals")
        .update({ status: "pending", review_note: note })
        .eq("id", withdrawal.id);
      await supabase.rpc("log_audit_event", {
        _user_id: userId,
        _event_type: "casino_withdrawal_manual_review",
        _event_details: { withdrawal_id: withdrawal.id, amount, reason: note, to_address: to_address.slice(0, 12) + "..." },
      });
      return await respond(200, {
        success: true,
        withdrawal_id: withdrawal.id,
        status: "pending",
        net_amount: netAmount,
        message: "Withdrawal queued for manual review",
      });
    }

    let txHash = "";
    try {
      // ---- Pre-broadcast hot wallet check ----
      const { usdt: hotUsdt, trx: hotTrx } = await getTronBalances(hotAddr);
      const GAS_MIN_TRX = 35; // TRC20 transfer burns ~28 TRX without staked energy; +activation if recipient is new
      if (hotUsdt < netAmount || hotTrx < GAS_MIN_TRX) {
        const reason = hotUsdt < netAmount
          ? `Hot wallet USDT empty (have ${hotUsdt.toFixed(2)}, need ${netAmount})`
          : `Hot wallet TRX gas low (${hotTrx.toFixed(2)} < ${GAS_MIN_TRX})`;
        const note = `Auto-broadcast blocked: ${reason}. Manual payout required.`;
        await supabase.from("crypto_withdrawals")
          .update({ status: "pending", review_note: note })
          .eq("id", withdrawal.id);
        await supabase.rpc("log_audit_event", {
          _user_id: userId,
          _event_type: "casino_withdrawal_hot_wallet_empty",
          _event_details: { withdrawal_id: withdrawal.id, hot_addr: hotAddr, hot_usdt: hotUsdt, hot_trx: hotTrx, requested: netAmount },
        });
        alertAdminsTelegram(supabase,
          `🚨 <b>HOT WALLET EMPTY</b>\n\n${reason}\nWithdrawal queued for manual payout.\n` +
          `User: <code>${userId.slice(0,8)}…</code>\nAmount: <b>${netAmount} USDT</b>\n` +
          `To: <code>${to_address}</code>\nTx code: <code>${withdrawal.tx_code}</code>`);
        return await respond(200, {
          success: true, withdrawal_id: withdrawal.id, status: "pending",
          net_amount: netAmount, message: "Hot wallet empty — queued for manual payout",
        });
      }

      // Retry broadcast up to 3 times
      const MAX_RETRIES = 3;
      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
          const result = await broadcastTrc20Usdt({
            privateKeyHex: pk, toAddress: to_address, amountUsdt: netAmount,
          });
          txHash = result.txid;
          break;
        } catch (retryErr) {
          console.error(`[casino-withdraw] broadcast attempt ${attempt}/${MAX_RETRIES} failed:`, retryErr);
          if (attempt === MAX_RETRIES) throw retryErr;
          await new Promise(r => setTimeout(r, 2000 * attempt)); // backoff
        }
      }

      // Wait for on-chain confirmation (poll ~60s)
      if (txHash) {
        const apiKey = Deno.env.get("TRONGRID_API_KEY") ?? "";
        const tronHeaders: Record<string, string> = { "Content-Type": "application/json" };
        if (apiKey) tronHeaders["TRON-PRO-API-KEY"] = apiKey;
        let confirmed = false;
        for (let i = 0; i < 20; i++) {
          await new Promise(r => setTimeout(r, 3000));
          try {
            const info = await fetch("https://api.trongrid.io/wallet/gettransactioninfobyid", {
              method: "POST", headers: tronHeaders, body: JSON.stringify({ value: txHash }),
            }).then(r => r.json());
            if (info?.id && info?.blockNumber) {
              const recv = info.receipt?.result;
              confirmed = !recv || recv === "SUCCESS";
              break;
            }
          } catch { /* keep polling */ }
        }
        if (!confirmed) {
          console.warn(`[casino-withdraw] tx ${txHash} not confirmed after 60s — marking pending`);
          const note = `Broadcast sent (tx: ${txHash}) but not confirmed within 60s. Manual check required.`;
          await supabase.from("crypto_withdrawals")
            .update({ status: "pending", tx_hash: txHash, review_note: note })
            .eq("id", withdrawal.id);
          alertAdminsTelegram(supabase,
            `⚠️ <b>WITHDRAWAL TX UNCONFIRMED</b>\n\nTx: <code>${txHash}</code>\n` +
            `Amount: <b>${netAmount} USDT</b>\nTo: <code>${to_address}</code>\n` +
            `Status set to pending. Check Tronscan.`);
          return await respond(200, {
            success: true, withdrawal_id: withdrawal.id, status: "pending",
            tx_hash: txHash, net_amount: netAmount,
            message: "Transaction broadcast but awaiting confirmation",
          });
        }
      }
    } catch (broadcastErr) {
      const msg = broadcastErr instanceof Error ? broadcastErr.message : "broadcast failed";
      console.error("[casino-withdraw] broadcast failed", msg);
      const note = `Auto-broadcast failed; manual payout required: ${msg}`.slice(0, 500);
      await supabase.from("crypto_withdrawals")
        .update({ status: "pending", review_note: note })
        .eq("id", withdrawal.id);
      await supabase.rpc("log_audit_event", {
        _user_id: userId,
        _event_type: "casino_withdrawal_manual_review",
        _event_details: { withdrawal_id: withdrawal.id, amount, reason: note, to_address: to_address.slice(0, 12) + "..." },
      });
      return await respond(200, {
        success: true,
        withdrawal_id: withdrawal.id,
        status: "pending",
        net_amount: netAmount,
        message: "Withdrawal queued for manual review",
      });
    }

    // Mark completed with tx_hash
    const { error: updErr } = await supabase.from("crypto_withdrawals")
      .update({ status: "completed", tx_hash: txHash, processed_at: new Date().toISOString() })
      .eq("id", withdrawal.id);
    if (updErr) console.error("[casino-withdraw] update completed failed", updErr);

    // Audit
    await supabase.rpc("log_audit_event", {
      _user_id: userId,
      _event_type: "casino_withdrawal_completed",
      _event_details: {
        chain: "TRC20", amount, net_amount: netAmount, tx_hash: txHash,
        to_address: to_address.slice(0, 12) + "...", withdrawal_id: withdrawal.id,
      },
    });

    // User email notification
    fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-event`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
      },
      body: JSON.stringify({
        user_id: userId,
        event: "withdrawal_completed",
        data: {
          amount, net_amount: netAmount, currency: "USDT", chain: "TRC20",
          to_address, tx_hash: txHash, tx_code: withdrawal.tx_code,
          explorer_url: `https://tronscan.org/#/transaction/${txHash}`,
        },
      }),
    }).catch((e) => console.error("notify-event failed", e));

    return await respond(200, {
      success: true,
      withdrawal_id: withdrawal.id,
      status: "completed",
      tx_hash: txHash,
      net_amount: netAmount,
      explorer_url: `https://tronscan.org/#/transaction/${txHash}`,
      message: "Withdrawal broadcast on-chain",
    });
  } catch (error) {
    const raw = error instanceof Error ? error.message : "Withdrawal failed";
    console.error("[casino-withdraw] Error:", raw);
    const isAuth = /Unauthorized/i.test(raw);
    // Whitelist user-actionable validation prefixes; everything else is opaque.
    const isKnown = /^(INSUFFICIENT|RATE_LIMIT|TOO_MANY|MIN_|MAX_|INVALID_|WITHDRAWAL_|WAGER_|KYC_|QUARANTINE|DEPOSIT_REQUIRED|BREAKER_|Withdrawal|Wallet|Deposit|Minimum|Maximum|Bonus)/i.test(raw);
    const status = isAuth ? 401 : 400;
    const safe = isAuth ? "Unauthorized" : (isKnown ? raw : "Withdrawal failed");
    return new Response(JSON.stringify({ error: safe }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status,
    });
  }
});
