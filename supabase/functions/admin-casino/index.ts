import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { resolveTronHotWalletPk } from "../_shared/tron-broadcast.ts";

const HOT_TRON_EXPECTED = "TUfGdNiecwpiAiwDS61oAKUBwZ9w6Y1H3z";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-admin-pin-session, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Unauthorized");
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !user) throw new Error("Unauthorized");

    // Check admin role
    const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: user.id, _role: "admin" });
    if (!isAdmin) throw new Error("Forbidden: admin role required");

    // Enforce admin PIN second factor — must match a live session token
    const pinToken = req.headers.get("x-admin-pin-session");
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!pinToken || !UUID_RE.test(pinToken)) {
      throw new Error("Admin PIN session required");
    }
    const { data: pinSession } = await supabase
      .from("admin_pin_sessions")
      .select("user_id, expires_at, created_at")
      .eq("token", pinToken)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (!pinSession || pinSession.user_id !== user.id) {
      throw new Error("Admin PIN session invalid or expired");
    }
    // High-risk financial mutations require a fresh PIN (< 5 minutes)
    if (Date.now() - new Date(pinSession.created_at).getTime() > 5 * 60_000) {
      throw new Error("Admin PIN session stale — re-enter PIN");
    }

    const { action, ...params } = await req.json();

    // ---- CREDIT / DEBIT user balance ----
    if (action === "credit_balance" || action === "debit_balance") {
      const { target_user_id, amount, note } = params;
      if (!target_user_id || !amount || typeof amount !== "number" || amount <= 0) throw new Error("Invalid params");
      if (amount > 1000000) throw new Error("Maximum amount is 1,000,000 USDT");
      if (note && (typeof note !== "string" || note.length > 500)) throw new Error("Note must be under 500 characters");

      const actualAmount = action === "credit_balance" ? amount : -amount;
      const txType = action === "credit_balance" ? "admin_credit" : "admin_debit";

      const newBalance = await supabase.rpc("update_casino_balance", {
        p_user_id: target_user_id,
        p_amount: actualAmount,
        p_type: txType,
        p_description: note || `Admin ${action === "credit_balance" ? "credit" : "debit"} by ${user.email}`,
      });

      await supabase.rpc("log_audit_event", {
        _user_id: user.id,
        _event_type: `admin_casino_${action}`,
        _event_details: { target_user_id, amount, note },
      });

      return new Response(JSON.stringify({ success: true, new_balance: newBalance.data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- APPROVE withdrawal ----
    if (action === "approve_withdrawal") {
      const { withdrawal_id } = params;
      if (!withdrawal_id) throw new Error("Missing withdrawal_id");

      // Atomic CAS: only one concurrent caller flips pending → processing.
      const { data: claimedRows, error: claimErr } = await supabase
        .from("crypto_withdrawals")
        .update({ status: "processing", reviewed_by: user.id, processed_at: new Date().toISOString() })
        .eq("id", withdrawal_id)
        .eq("status", "pending")
        .select("*");
      if (claimErr) throw claimErr;
      if (!claimedRows || claimedRows.length === 0) {
        throw new Error("Withdrawal not found or already processed");
      }
      const w = claimedRows[0];

      // Real on-chain broadcast — no mock tx hashes.
      const chainNorm = String(w.chain || "").toUpperCase();
      if (chainNorm !== "TRC20") {
        await supabase.from("crypto_withdrawals")
          .update({ status: "pending", reviewed_by: null, processed_at: null })
          .eq("id", withdrawal_id);
        throw new Error(`On-chain broadcast for ${chainNorm} is not implemented; cannot auto-approve`);
      }

      let tronPk: string;
      try {
        const r = await resolveTronHotWalletPk(supabase, { expectedAddress: HOT_TRON_EXPECTED });
        tronPk = r.pk;
      } catch (e) {
        await supabase.from("crypto_withdrawals")
          .update({ status: "pending", reviewed_by: null, processed_at: null })
          .eq("id", withdrawal_id);
        throw new Error(`No TRON signing key available: ${(e as Error).message}`);
      }

      let realTxHash: string;
      try {
        const result = await broadcastTrc20Usdt({
          privateKeyHex: tronPk,
          toAddress: w.to_address,
          amountUsdt: Number(w.net_amount ?? w.amount),
        });
        realTxHash = result.txid;
      } catch (e) {
        await supabase.from("crypto_withdrawals")
          .update({ status: "pending", reviewed_by: null, processed_at: null,
                    review_note: `Broadcast failed: ${(e as Error).message}` })
          .eq("id", withdrawal_id);
        throw e;
      }

      await supabase
        .from("crypto_withdrawals")
        .update({ status: "completed", tx_hash: realTxHash })
        .eq("id", withdrawal_id);

      await supabase.rpc("log_audit_event", {
        _user_id: user.id,
        _event_type: "admin_withdrawal_approved",
        _event_details: { withdrawal_id, user_id: w.user_id, amount: w.amount },
      });

      fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-event`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
        },
        body: JSON.stringify({
          user_id: w.user_id,
          event: "withdrawal_approved",
          data: { amount: w.amount, currency: "USDT", chain: w.chain },
        }),
      }).catch((e) => console.error("notify-event failed", e));

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- FORCE COMPLETE / FAIL stuck withdrawal ----
    if (action === "force_complete_withdrawal") {
      const { withdrawal_id, tx_hash, mark_failed, reason } = params;
      if (!withdrawal_id) throw new Error("Missing withdrawal_id");
      const { data, error } = await supabase.rpc("admin_force_complete_withdrawal", {
        p_withdrawal_id: withdrawal_id,
        p_tx_hash: tx_hash || null,
        p_mark_failed: !!mark_failed,
        p_reason: reason || null,
      });
      if (error) throw new Error(error.message);
      return new Response(JSON.stringify(data ?? { success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- REJECT withdrawal ----
    if (action === "reject_withdrawal") {
      const { withdrawal_id, reason } = params;
      if (!withdrawal_id) throw new Error("Missing withdrawal_id");
      if (reason && (typeof reason !== "string" || reason.length > 500)) throw new Error("Reason must be under 500 characters");

      // Atomic CAS: only one concurrent caller flips pending → rejected.
      const { data: rejectedRows, error: rejErr } = await supabase
        .from("crypto_withdrawals")
        .update({ status: "rejected", reviewed_by: user.id, review_note: reason, processed_at: new Date().toISOString() })
        .eq("id", withdrawal_id)
        .eq("status", "pending")
        .select("*");
      if (rejErr) throw rejErr;
      if (!rejectedRows || rejectedRows.length === 0) {
        throw new Error("Withdrawal not found or already processed");
      }
      const w = rejectedRows[0];

      // Refund balance exactly once (post-CAS).
      await supabase.rpc("update_casino_balance", {
        p_user_id: w.user_id,
        p_amount: w.amount,
        p_type: "withdrawal_refund",
        p_reference_id: w.id,
        p_description: `Withdrawal rejected: ${reason || "No reason given"}`,
      });

      await supabase.rpc("log_audit_event", {
        _user_id: user.id,
        _event_type: "admin_withdrawal_rejected",
        _event_details: { withdrawal_id, user_id: w.user_id, amount: w.amount, reason },
      });

      fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-event`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
        },
        body: JSON.stringify({
          user_id: w.user_id,
          event: "withdrawal_rejected",
          data: { amount: w.amount, currency: "USDT", chain: w.chain, reason: reason || "Not specified" },
        }),
      }).catch((e) => console.error("notify-event failed", e));

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- OWNER WITHDRAW (profit withdrawal) ----
    if (action === "owner_withdraw") {
      console.log("[owner_withdraw] start", { user: user.email, params });
      const { amount, chain, to_address } = params;
      const withdrawAmount = Number(amount);
      const normalizedChain = String(chain || "").trim().toUpperCase().replace(/\s+/g, "").replace(/\/USDT$/, "");
      const destinationAddress = String(to_address || "").trim();
      if (!Number.isFinite(withdrawAmount) || withdrawAmount <= 0) throw new Error("Invalid amount");
      if (withdrawAmount > 1000000) throw new Error("Maximum withdrawal is 1,000,000 USDT");
      if (!['TRC20', 'ERC20', 'BTC', 'BEP20'].includes(normalizedChain)) throw new Error("Invalid chain");
      if (destinationAddress.length < 20 || destinationAddress.length > 100) throw new Error("Invalid wallet address");

      console.log("[owner_withdraw] validated", { withdrawAmount, normalizedChain });

      const { data: treasury, error: treasuryErr } = await supabase.from("treasury_summary").select("*").single();
      if (treasuryErr) {
        console.error("[owner_withdraw] treasury_summary read failed", treasuryErr);
        throw new Error(`Treasury read failed: ${treasuryErr.message}`);
      }
      if (!treasury || Number(treasury.available_profit) < withdrawAmount) {
        throw new Error(`Insufficient available profit. Available: $${Number(treasury?.available_profit || 0).toFixed(2)}`);
      }

      const { data: hotWallet, error: hotWalletErr } = await supabase
        .from("platform_wallets")
        .select("balance")
        .eq("wallet_type", "hot")
        .eq("chain", normalizedChain)
        .maybeSingle();
      if (hotWalletErr) {
        console.error("[owner_withdraw] hot wallet read failed", hotWalletErr);
        throw new Error(`Hot wallet read failed: ${hotWalletErr.message}`);
      }
      if (!hotWallet) throw new Error(`${normalizedChain} hot wallet is not configured`);
      if (Number(hotWallet.balance) < withdrawAmount) {
        throw new Error(`Insufficient ${normalizedChain} hot wallet balance. Available: $${Number(hotWallet.balance || 0).toFixed(2)}`);
      }

      console.log("[owner_withdraw] balances OK", { hot: hotWallet.balance });

      // ---- Real on-chain broadcast (TRC20). NO silent mock fallback. ----
      let txHash: string;
      const broadcastMode: "real" = "real";

      if (normalizedChain === "TRC20") {
        const { pk: tronPk, address: hotAddr } = await resolveTronHotWalletPk(supabase, { expectedAddress: HOT_TRON_EXPECTED });
        console.log("[owner_withdraw] TRON key resolved", { addr: hotAddr });

        console.log("[owner_withdraw] broadcasting TRC20 via TronGrid", { to: destinationAddress, amount: withdrawAmount });
        const result = await broadcastTrc20Usdt({
          privateKeyHex: tronPk,
          toAddress: destinationAddress,
          amountUsdt: withdrawAmount,
        });
        txHash = result.txid;
        console.log("[owner_withdraw] TRC20 broadcast OK", { txHash });
      } else {
        // Non-TRC20 chains not yet implemented — surface that explicitly instead of mocking.
        throw new Error(`On-chain broadcast for ${normalizedChain} is not implemented yet`);
      }

      // Atomic hot wallet deduction
      const { error: walletErr } = await supabase.rpc("decrement_platform_wallet", {
        p_chain: normalizedChain,
        p_amount: withdrawAmount,
      });
      if (walletErr) {
        console.error("[owner_withdraw] decrement_platform_wallet failed", walletErr);
        throw new Error(walletErr.message || "Hot wallet deduction failed");
      }

      await supabase.rpc("log_audit_event", {
        _user_id: user.id,
        _event_type: "owner_profit_withdrawal",
        _event_details: {
          amount: withdrawAmount,
          chain: normalizedChain,
          to_address: destinationAddress.slice(0, 12) + "...",
          mode: broadcastMode,
          tx_hash: txHash,
        },
      });

      const { data: ow, error: owErr } = await supabase
        .from("owner_withdrawals")
        .insert({
          amount: withdrawAmount,
          chain: normalizedChain,
          to_address: destinationAddress,
          status: "completed",
          initiated_by: user.id,
          tx_hash: txHash,
          processed_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (owErr) {
        console.error("[owner_withdraw] insert owner_withdrawals failed", owErr);
        throw owErr;
      }

      console.log("[owner_withdraw] done", { id: ow.id, mode: broadcastMode });
      return new Response(JSON.stringify({
        success: true,
        withdrawal_id: ow.id,
        tx_hash: txHash,
        mode: broadcastMode,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- UPDATE casino config (PIN-gated) ----
    if (action === "update_casino_config") {
      const { config } = params;
      if (!config || typeof config !== "object") throw new Error("Invalid config");

      const ALLOWED_KEYS = new Set([
        "platform_wallet_address", "maintenance_mode",
        "min_bet", "max_bet", "min_deposit", "max_deposit",
        "min_withdrawal", "max_withdrawal", "withdrawal_fee", "auto_approve_threshold",
        "game_enabled_crash","game_enabled_dice","game_enabled_mines","game_enabled_coinflip",
        "game_enabled_plinko","game_enabled_limbo","game_enabled_wheel","game_enabled_keno","game_enabled_hilo",
        "house_edge_crash","house_edge_dice","house_edge_mines","house_edge_coinflip",
        "house_edge_plinko","house_edge_limbo","house_edge_wheel","house_edge_keno","house_edge_hilo",
        "did_presenter_id", "did_voice_id", "ai_coach_enabled",
      ]);
      const STRING_KEYS = new Set(["did_presenter_id", "did_voice_id"]);
      const sanitized: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(config)) {
        if (!ALLOWED_KEYS.has(k)) continue;
        if (k === "platform_wallet_address") {
          if (v !== null && v !== "" && (typeof v !== "string" || v.length > 200)) throw new Error("Invalid wallet address");
          sanitized[k] = v ?? "";
        } else if (STRING_KEYS.has(k)) {
          if (v !== null && v !== "" && (typeof v !== "string" || (v as string).length > 500)) throw new Error(`Invalid value for ${k}`);
          sanitized[k] = v ?? null;
        } else if (k === "maintenance_mode" || k === "ai_coach_enabled" || k.startsWith("game_enabled_")) {
          sanitized[k] = Boolean(v);
        } else {
          const n = Number(v);
          if (!Number.isFinite(n) || n < 0 || n > 1e12) throw new Error(`Invalid value for ${k}`);
          sanitized[k] = n;
        }
      }

      const { error: upErr } = await supabase
        .from("admin_casino_config")
        .update({ ...sanitized, updated_at: new Date().toISOString(), updated_by: user.id })
        .eq("id", "default");
      if (upErr) throw upErr;

      await supabase.rpc("log_audit_event", {
        _user_id: user.id,
        _event_type: "admin_casino_config_updated",
        _event_details: { keys: Object.keys(sanitized) },
      });

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- BONUS CAMPAIGNS ----
    if (action === "create_campaign") {
      const { name, amount, wagering_req, expiry, max_users } = params;
      if (!name || typeof name !== "string" || name.length < 1 || name.length > 100) throw new Error("Invalid campaign name");
      const amt = Number(amount), wag = Number(wagering_req), maxU = Number(max_users);
      if (!Number.isFinite(amt) || amt <= 0 || amt > 100000) throw new Error("Invalid amount");
      if (!Number.isFinite(wag) || wag < 1 || wag > 100) throw new Error("Invalid wagering requirement");
      if (!Number.isFinite(maxU) || maxU < 1 || maxU > 1000000) throw new Error("Invalid max users");
      let expiryIso: string | null = null;
      if (expiry) { const d = new Date(expiry); if (isNaN(d.getTime())) throw new Error("Invalid expiry"); expiryIso = d.toISOString(); }
      const { data: row, error: insErr } = await supabase.from("bonus_campaigns").insert({
        name: name.trim(), amount: amt, wagering_req: wag, expiry: expiryIso, max_users: maxU, is_active: true,
      }).select().single();
      if (insErr) throw insErr;
      await supabase.rpc("log_audit_event", { _user_id: user.id, _event_type: "admin_campaign_created", _event_details: { id: row.id, name: row.name, amount: amt } });
      return new Response(JSON.stringify({ success: true, campaign: row }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "toggle_campaign") {
      const { id, is_active } = params;
      if (!id) throw new Error("Missing id");
      const { error: upErr } = await supabase.from("bonus_campaigns").update({ is_active: Boolean(is_active) }).eq("id", id);
      if (upErr) throw upErr;
      await supabase.rpc("log_audit_event", { _user_id: user.id, _event_type: "admin_campaign_toggled", _event_details: { id, is_active: Boolean(is_active) } });
      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "delete_campaign") {
      const { id } = params;
      if (!id) throw new Error("Missing id");
      const { error: delErr } = await supabase.from("bonus_campaigns").delete().eq("id", id);
      if (delErr) throw delErr;
      await supabase.rpc("log_audit_event", { _user_id: user.id, _event_type: "admin_campaign_deleted", _event_details: { id } });
      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ---- TREASURY: sync TRON hot wallet address via resolveTronHotWalletPk ----
    if (action === "treasury_sync_tron") {
      const { address: tronAddress } = await resolveTronHotWalletPk(supabase, { expectedAddress: HOT_TRON_EXPECTED });

      await supabase.from("platform_wallets").upsert({
        wallet_type: "hot", chain: "TRC20",
        wallet_address: tronAddress, updated_at: new Date().toISOString(),
      }, { onConflict: "wallet_type,chain" });

      await supabase.from("admin_casino_config").update({
        platform_tron_address: tronAddress, updated_by: user.id,
      }).eq("id", "default");

      await supabase.rpc("log_audit_event", {
        _user_id: user.id, _event_type: "treasury_sync_tron",
        _event_details: { address: tronAddress },
      });
      return new Response(JSON.stringify({ success: true, address: tronAddress }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }


    // ---- TREASURY: add cold wallet ----
    if (action === "treasury_add_cold") {
      const { chain, address, label } = params;
      const { data, error } = await supabase.rpc("admin_upsert_cold_wallet", {
        p_chain: String(chain || "").toUpperCase(),
        p_address: String(address || ""),
        p_label: label ? String(label).slice(0, 100) : null,
      });
      if (error) throw error;
      return new Response(JSON.stringify({ success: true, id: data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- TREASURY: clear cold wallet (zero balance + remove address) ----
    if (action === "treasury_clear_cold") {
      const { chain } = params;
      if (!chain) throw new Error("Missing chain");
      const { error } = await supabase.from("platform_wallets")
        .update({ wallet_address: null, label: null, balance: 0, native_balance: 0 })
        .eq("wallet_type", "cold").eq("chain", String(chain).toUpperCase());
      if (error) throw error;
      await supabase.rpc("log_audit_event", {
        _user_id: user.id, _event_type: "admin_cold_wallet_clear",
        _event_details: { chain },
      });
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- TREASURY: batch broadcast small pending TRC20 withdrawals on-chain ----
    if (action === "process_all_small_withdrawals") {
      const max = Number(params?.max_amount ?? 50);
      const { data: list, error } = await supabase.rpc("admin_list_small_pending_withdrawals",
        { p_max_amount: max });
      if (error) throw error;

      // Resolve TRON signing key once via shared resolver (DB-first, env fallback, address-checked).
      const { pk: tronPk } = await resolveTronHotWalletPk(supabase, { expectedAddress: HOT_TRON_EXPECTED });

      let processed = 0; let failed = 0; let skipped = 0;
      for (const row of (list ?? []) as any[]) {
        if (String(row.chain || "").toUpperCase() !== "TRC20") { skipped++; continue; }
        try {
          await supabase.from("crypto_withdrawals")
            .update({ status: "processing", reviewed_by: user.id, processed_at: new Date().toISOString() })
            .eq("id", row.id).eq("status", "pending");

          const result = await broadcastTrc20Usdt({
            privateKeyHex: tronPk,
            toAddress: row.to_address,
            amountUsdt: Number(row.net_amount ?? row.amount),
          });

          await supabase.from("crypto_withdrawals")
            .update({ status: "completed", tx_hash: result.txid })
            .eq("id", row.id);
          processed++;
        } catch (e) {
          await supabase.from("crypto_withdrawals")
            .update({ status: "pending", reviewed_by: null, processed_at: null,
                      review_note: `Auto-broadcast failed: ${(e as Error).message}` })
            .eq("id", row.id);
          failed++;
        }
      }
      await supabase.rpc("log_audit_event", {
        _user_id: user.id, _event_type: "admin_auto_process_withdrawals",
        _event_details: { processed, failed, skipped, max },
      });
      return new Response(JSON.stringify({ success: true, processed, failed, skipped, total: (list ?? []).length }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- TREASURY: sweep hot wallet → cold wallet on-chain ----
    if (action === "treasury_sweep") {
      const chain = String(params?.chain || "").toUpperCase();
      if (chain !== "TRC20") {
        throw new Error(`Sweep for ${chain || "(none)"} is not implemented yet. Only TRC20 is supported.`);
      }

      // Resolve signing key via shared resolver (DB-first, env fallback, address-checked).
      const { pk: tronPk } = await resolveTronHotWalletPk(supabase, { expectedAddress: HOT_TRON_EXPECTED });

      // Resolve hot + cold addresses
      const { data: wallets, error: wErr } = await supabase
        .from("platform_wallets")
        .select("wallet_type, wallet_address")
        .eq("chain", "TRC20")
        .in("wallet_type", ["hot", "cold"]);
      if (wErr) throw wErr;
      const hot = wallets?.find((w: any) => w.wallet_type === "hot")?.wallet_address;
      const cold = wallets?.find((w: any) => w.wallet_type === "cold")?.wallet_address;
      if (!hot) throw new Error("TRC20 hot wallet address is not configured");
      if (!cold) throw new Error("TRC20 cold wallet address is not configured");
      if (hot === cold) throw new Error("Hot and cold addresses are identical — refusing to sweep");

      // Override amount or read live USDT balance from TronGrid
      let amountUsdt = Number(params?.amount ?? 0);
      const reserveUsdt = Number(params?.reserve_usdt ?? 1); // dust reserve
      if (!amountUsdt) {
        const acct = await fetch(`https://api.trongrid.io/v1/accounts/${hot}`).then((r) => r.json());
        const row = Array.isArray(acct?.data) && acct.data[0] ? acct.data[0] : null;
        let usdt = 0;
        if (Array.isArray(row?.trc20)) {
          for (const e of row.trc20) {
            const raw = e?.["TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"];
            if (raw != null) usdt = Number(raw) / 1_000_000;
          }
        }
        amountUsdt = Math.max(0, usdt - reserveUsdt);
      }
      if (amountUsdt <= 0) {
        return new Response(JSON.stringify({
          success: false, error: "Nothing to sweep (hot USDT below reserve)",
          hot, cold, amount: 0,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      // Verify TRX gas (>= 15 TRX recommended for a single USDT transfer)
      const trxAcct = await fetch(`https://api.trongrid.io/v1/accounts/${hot}`).then((r) => r.json());
      const trxBal = Number(trxAcct?.data?.[0]?.balance ?? 0) / 1_000_000;
      if (trxBal < 15) {
        return new Response(JSON.stringify({
          success: false,
          error: `Hot wallet has only ${trxBal.toFixed(2)} TRX — needs ~15 TRX for gas. Fund TRX before sweeping.`,
          hot, cold, amount: amountUsdt, trx: trxBal,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const result = await broadcastTrc20Usdt({
        privateKeyHex: tronPk,
        toAddress: cold,
        amountUsdt,
      });

      await supabase.rpc("log_audit_event", {
        _user_id: user.id, _event_type: "treasury_sweep",
        _event_details: { chain, hot, cold, amount: amountUsdt, tx_hash: result.txid },
      });

      return new Response(JSON.stringify({
        success: true, chain, hot, cold, amount: amountUsdt, tx_hash: result.txid,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ---- CREATE USER (admin-provisioned account) ----
    if (action === "create_user") {
      const emailRaw = String(params?.email ?? "").trim().toLowerCase();
      const fullName = params?.full_name ? String(params.full_name).trim().slice(0, 120) : null;
      const startingBalance = Number(params?.starting_balance ?? 0);
      const markVerified = params?.mark_email_verified !== false; // default true
      const sendNotice = params?.send_welcome_notification !== false; // default true

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) throw new Error("Invalid email");
      if (Number.isNaN(startingBalance) || startingBalance < 0 || startingBalance > 1_000_000) {
        throw new Error("Starting balance must be between 0 and 1,000,000 USDT");
      }

      // Reject if a profile already exists for this email
      const { data: existingProfile } = await supabase
        .from("profiles").select("id").eq("email", emailRaw).maybeSingle();
      if (existingProfile) throw new Error("A user with this email already exists");

      // Create the auth user — DB triggers (handle_new_user, handle_new_user_role,
      // handle_new_wallet) will provision profile, casino_wallet, role, wallet.
      const { data: created, error: cErr } = await supabase.auth.admin.createUser({
        email: emailRaw,
        email_confirm: markVerified,
        user_metadata: fullName ? { full_name: fullName, created_by_admin: user.id } : { created_by_admin: user.id },
      });
      if (cErr || !created?.user) throw new Error(cErr?.message || "Failed to create auth user");
      const newUserId = created.user.id;

      // Patch profile full_name if provided (trigger may set it from metadata,
      // but be explicit to handle older trigger versions).
      if (fullName) {
        await supabase.from("profiles").update({ full_name: fullName }).eq("id", newUserId);
      }

      // Optional starting credit — reuses the same SECURITY DEFINER RPC as
      // credit_balance so balance_before/after and audit are consistent.
      if (startingBalance > 0) {
        await supabase.rpc("update_casino_balance", {
          p_user_id: newUserId,
          p_amount: startingBalance,
          p_type: "admin_credit",
          p_description: `Admin-provisioned starting balance by ${user.email}`,
        });
      }

      // In-app welcome notification
      if (sendNotice) {
        await supabase.from("notifications").insert({
          user_id: newUserId,
          title: "Welcome to UONO",
          body: "Your account was created by an administrator. Sign in with your email to get a one-time code.",
          level: "info",
          created_by: user.id,
        });
      }

      await supabase.rpc("log_audit_event", {
        _user_id: user.id,
        _event_type: "admin_create_user",
        _event_details: { new_user_id: newUserId, email: emailRaw, starting_balance: startingBalance },
      });

      return new Response(JSON.stringify({
        success: true,
        user_id: newUserId,
        email: emailRaw,
        starting_balance: startingBalance,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    throw new Error("Unknown action: " + action);
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Admin action failed";
    const stack = error instanceof Error ? error.stack : undefined;
    console.error("admin-casino error:", msg, stack);
    // Return 200 with {error} so supabase.functions.invoke surfaces the message
    // (FunctionsHttpError on non-2xx swallows the response body in the JS client).
    return new Response(JSON.stringify({ error: msg, success: false }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

// ===== TRC20 USDT broadcast via TronGrid (fetch-based, no tronweb) =====
// Implements TriggerSmartContract → sign(SHA256(raw_data)) with secp256k1 → BroadcastTransaction.
async function broadcastTrc20Usdt(opts: {
  privateKeyHex: string;
  toAddress: string; // base58 TRON address
  amountUsdt: number;
}): Promise<{ txid: string }> {
  const { secp256k1 } = await import("https://esm.sh/@noble/curves@1.4.0/secp256k1");
  const { sha256 } = await import("https://esm.sh/@noble/hashes@1.4.0/sha256");

  const USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"; // TRC20 USDT
  const TRONGRID = "https://api.trongrid.io";

  const pkClean = opts.privateKeyHex.replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(pkClean)) {
    throw new Error("PLATFORM_TRON_PRIVATE_KEY must be 32-byte hex (64 chars)");
  }

  // Derive owner TRON address from private key
  const pubKey = secp256k1.getPublicKey(pkClean, false); // 65 bytes uncompressed (0x04 || X || Y)
  const { keccak_256 } = await import("https://esm.sh/@noble/hashes@1.4.0/sha3");
  const addrBytes = new Uint8Array(21);
  addrBytes[0] = 0x41;
  addrBytes.set(keccak_256(pubKey.slice(1)).slice(-20), 1);
  const ownerHex = Array.from(addrBytes).map((b) => b.toString(16).padStart(2, "0")).join("");

  // Encode amount (USDT 6 decimals) as 32-byte big-endian
  const amountUnits = BigInt(Math.round(opts.amountUsdt * 1_000_000));
  const amountHex = amountUnits.toString(16).padStart(64, "0");

  // Convert recipient base58 → 20-byte hex (strip 0x41 prefix and 4-byte checksum)
  const toHex = base58CheckToHex(opts.toAddress);
  if (!toHex.startsWith("41") || toHex.length !== 42) {
    throw new Error(`Invalid TRON address: ${opts.toAddress}`);
  }
  const toParam = "000000000000000000000000" + toHex.slice(2); // 32-byte left-padded

  // ERC20-style transfer(address,uint256) selector: a9059cbb
  const parameter = "a9059cbb" + toParam + amountHex;

  const trigger = await fetch(`${TRONGRID}/wallet/triggersmartcontract`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      owner_address: ownerHex,
      contract_address: addressToHex(USDT_CONTRACT),
      function_selector: "transfer(address,uint256)",
      parameter: toParam + amountHex,
      fee_limit: 100_000_000, // 100 TRX
      call_value: 0,
    }),
  });
  const triggerJson = await trigger.json();
  if (!trigger.ok || !triggerJson.transaction) {
    throw new Error(`TronGrid triggersmartcontract failed: ${JSON.stringify(triggerJson).slice(0, 300)}`);
  }
  const tx = triggerJson.transaction;
  const rawHex: string = tx.raw_data_hex;

  // Sign SHA256(raw_data_hex bytes)
  const rawBytes = hexToBytes(rawHex);
  const msgHash = sha256(rawBytes);
  const sig = secp256k1.sign(msgHash, pkClean, { lowS: true });
  const sigBytes = new Uint8Array(65);
  sigBytes.set(hexToBytes(sig.toCompactHex()), 0);
  sigBytes[64] = sig.recovery ?? 0;
  const signature = Array.from(sigBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  tx.signature = [signature];

  const broadcast = await fetch(`${TRONGRID}/wallet/broadcasttransaction`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(tx),
  });
  const bjson = await broadcast.json();
  if (!broadcast.ok || !bjson.result) {
    throw new Error(`TronGrid broadcast failed: ${JSON.stringify(bjson).slice(0, 300)}`);
  }
  return { txid: bjson.txid || tx.txID };
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/, "");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function addressToHex(base58: string): string {
  return base58CheckToHex(base58);
}

function base58CheckToHex(b58: string): string {
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let num = 0n;
  for (const ch of b58) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error("Invalid base58 character");
    num = num * 58n + BigInt(i);
  }
  let hex = num.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  // Account for leading zeros (encoded as '1's)
  let leading = 0;
  for (const ch of b58) { if (ch === "1") leading++; else break; }
  const padded = "00".repeat(leading) + hex;
  // Strip 4-byte checksum
  return padded.slice(0, padded.length - 8);
}

// AES-GCM decrypt — matches generate-platform-wallets format exactly:
//   payload = `${iv_hex}:${ciphertext_hex}` (ciphertext includes 16-byte GCM tag)
//   key     = SHA-256(secret_string) raw bytes
async function decryptStoredKey(payload: string, secret: string): Promise<string> {
  const parts = payload.split(":");
  if (parts.length !== 2) throw new Error("Invalid encrypted payload format (expected iv_hex:ct_hex)");
  const iv = hexToBytes(parts[0]);
  const ct = hexToBytes(parts[1]);
  if (iv.length !== 12) throw new Error(`Invalid IV length: ${iv.length}`);
  const enc = new TextEncoder();
  const rawKey = await crypto.subtle.digest("SHA-256", enc.encode(secret));
  const key = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["decrypt"]);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(pt);
}

// Fail-closed accessor: require dedicated PLATFORM_WALLET_ENCRYPTION_KEY.
// No service-role-derived fallback — compromise of the service role key alone
// must not be sufficient to decrypt stored hot-wallet private keys.
async function deriveFallbackEncSecret(): Promise<string> {
  throw new Error(
    "PLATFORM_WALLET_ENCRYPTION_KEY is not configured. " +
    "Set this dedicated project secret before performing on-chain withdrawals."
  );
}
