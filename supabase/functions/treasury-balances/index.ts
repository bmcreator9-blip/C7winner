// Live blockchain balance sync for platform_wallets (hot + cold).
// Callable by admin OR by service-role/anon cron with x-cron-key matching service role.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { sendTelegramMessage } from "../_shared/telegram.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-admin-pin-session, x-cron-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const USDT = {
  ERC20: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
  BEP20: "0x55d398326f99059fF775485246999027B3197955",
  TRC20: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
};

const NATIVE_MIN: Record<string, number> = {
  TRC20: 100, ERC20: 0.01, BEP20: 0.02, BTC: 0.0005,
};
const LOW_USDT_THRESHOLD = 50;

type WalletRow = {
  id: string; chain: string; wallet_type: string;
  wallet_address: string | null; label: string | null;
  balance: number | string; native_balance: number | string;
  min_balance_alert: number | string; last_synced_at: string | null;
  sync_mode: "manual" | "observe" | "auto" | string;
  onchain_balance: number | string; onchain_native_balance: number | string;
};

async function evmUsdtBalance(rpc: string, contract: string, owner: string): Promise<number> {
  const data = "0x70a08231" + "000000000000000000000000" + owner.replace(/^0x/, "").toLowerCase();
  const r = await fetch(rpc, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call",
      params: [{ to: contract, data }, "latest"] }),
  });
  const j = await r.json();
  if (!j.result) return 0;
  return Number(BigInt(j.result)) / 1_000_000;
}

async function evmNativeBalance(rpc: string, owner: string, decimals = 18): Promise<number> {
  const r = await fetch(rpc, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBalance",
      params: [owner, "latest"] }),
  });
  const j = await r.json();
  if (!j.result) return 0;
  return Number(BigInt(j.result)) / 10 ** decimals;
}

async function tronBalances(addr: string): Promise<{ usdt: number; trx: number }> {
  const r = await fetch(`https://api.trongrid.io/v1/accounts/${addr}`);
  const j = await r.json();
  const acct = Array.isArray(j?.data) && j.data[0] ? j.data[0] : null;
  const trx = acct?.balance ? Number(acct.balance) / 1_000_000 : 0;
  let usdt = 0;
  if (Array.isArray(acct?.trc20)) {
    for (const entry of acct.trc20) {
      const raw = entry?.[USDT.TRC20];
      if (raw != null) usdt = Number(raw) / 1_000_000;
    }
  }
  return { usdt, trx };
}

async function btcBalance(addr: string): Promise<number> {
  const r = await fetch(`https://mempool.space/api/address/${addr}`);
  if (!r.ok) return 0;
  const j = await r.json();
  const funded = Number(j?.chain_stats?.funded_txo_sum ?? 0);
  const spent = Number(j?.chain_stats?.spent_txo_sum ?? 0);
  return (funded - spent) / 1e8;
}

async function fetchChain(w: WalletRow): Promise<{ usdt: number; native: number; ok: boolean; error: string | null }> {
  const addr = (w.wallet_address || "").trim();
  if (!addr) return { usdt: 0, native: 0, ok: false, error: "no_address" };
  const chain = w.chain?.toUpperCase()?.trim();
  try {
    if (chain === "TRC20" || chain === "TRON") {
      const { usdt, trx } = await tronBalances(addr);
      return { usdt, native: trx, ok: true, error: null };
    }
    if (chain === "ERC20" || chain === "ETH") {
      const rpc = Deno.env.get("ALCHEMY_ETH_RPC");
      if (!rpc) return { usdt: 0, native: 0 };
      const [usdt, eth] = await Promise.all([
        evmUsdtBalance(rpc, USDT.ERC20, addr),
        evmNativeBalance(rpc, addr, 18),
      ]);
      return { usdt, native: eth };
    }
    if (chain === "BEP20" || chain === "BSC") {
      const rpc = Deno.env.get("ALCHEMY_BSC_RPC") || "https://bsc-dataseed.binance.org";
      const [usdt, bnb] = await Promise.all([
        evmUsdtBalance(rpc, USDT.BEP20, addr),
        evmNativeBalance(rpc, addr, 18),
      ]);
      return { usdt, native: bnb };
    }
    if (chain === "BTC" || chain === "BITCOIN") {
      const btc = await btcBalance(addr);
      return { usdt: 0, native: btc };
    }
  } catch (e) {
    const msg = (e as Error).message;
    console.error(`[treasury-balances] ${w.chain} fetch failed`, msg);
    return { usdt: 0, native: 0, ok: false, error: msg };
  }
  return { usdt: 0, native: 0, ok: false, error: "unsupported_chain" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", SERVICE_KEY,
    { auth: { persistSession: false } });

  try {
    const auth = req.headers.get("Authorization") ?? "";
    const cronKey = req.headers.get("x-cron-key") ?? "";
    const bearer = auth.replace(/^Bearer\s+/i, "");

    // Cron / internal callers MUST present the service-role key (either as
    // bearer or via x-cron-key). We deliberately do NOT trust an unverified
    // JWT `role` claim — `verify_jwt = false` means Supabase has not
    // validated the signature, so a `none`-alg token could otherwise spoof
    // service_role and bypass the admin check.
    const isCron =
      (!!bearer && bearer === SERVICE_KEY) ||
      (!!cronKey && cronKey === SERVICE_KEY);

    console.log("[treasury-balances] auth:", { isCron, hasBearer: !!bearer });


    if (!isCron) {
      if (!auth) throw new Error("Unauthorized");
      const { data: { user } } = await supabase.auth.getUser(bearer);
      if (!user) throw new Error("Unauthorized");
      const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: user.id, _role: "admin" });
      if (!isAdmin) throw new Error("Admin only");
    }

    let body: any = {};
    try { body = await req.json(); } catch {}
    const onlyChain = typeof body?.chain === "string" ? String(body.chain).toUpperCase().trim() : null;

    const { data: wallets, error } = await supabase
      .from("platform_wallets")
      .select("id, chain, wallet_type, wallet_address, label, balance, native_balance, min_balance_alert, last_synced_at, sync_mode, onchain_balance, onchain_native_balance")
      .order("wallet_type")
      .order("chain");
    if (error) throw error;

    const targets = (wallets ?? []).filter(w =>
      (!onlyChain || (w.chain?.toUpperCase()?.trim() === onlyChain)) && w.wallet_address
    ) as WalletRow[];

    const results = await Promise.all(targets.map(async (w) => {
      const { usdt, native, ok, error: fetchErr } = await fetchChain(w);
      const chainU = w.chain?.toUpperCase()?.trim();
      const observedBalance = (chainU === "BTC" || chainU === "BITCOIN") ? native : usdt;

      const nowIso = new Date().toISOString();
      const mode = (w.sync_mode ?? "manual").toLowerCase();

      // Build update: observed columns always; authoritative balance only in 'auto' AND on success.
      const patch: Record<string, unknown> = {
        onchain_synced_at: nowIso,
        onchain_sync_error: ok ? null : fetchErr,
        updated_at: nowIso,
      };
      if (ok) {
        patch.onchain_balance = observedBalance ?? 0;
        patch.onchain_native_balance = native ?? 0;
        if (mode === "auto") {
          patch.balance = observedBalance ?? 0;
          patch.native_balance = native ?? 0;
          patch.last_synced_at = nowIso;
        }
      }

      const { error: upErr } = await supabase
        .from("platform_wallets")
        .update(patch)
        .eq("id", w.id);

      if (upErr) {
        console.error("Write failed:", w.chain, upErr.message);
      } else {
        console.log(`✅ ${w.chain} ${w.wallet_type} [${mode}] observed=${observedBalance} native=${native} ok=${ok}`);
      }

      // Authoritative balance for alerts/UI
      const authoritative = mode === "auto" && ok
        ? observedBalance
        : Number(w.balance);
      const drift = ok ? Number(observedBalance) - Number(w.balance) : null;

      return {
        id: w.id, chain: w.chain, wallet_type: w.wallet_type,
        address: w.wallet_address, label: w.label,
        sync_mode: mode,
        usdt: authoritative,
        onchain_usdt: ok ? observedBalance : Number(w.onchain_balance),
        native: mode === "auto" && ok ? native : Number(w.native_balance),
        onchain_native: ok ? native : Number(w.onchain_native_balance),
        drift,
        fetch_ok: ok,
        fetch_error: fetchErr,
        native_min: NATIVE_MIN[chainU ?? ""] ?? 0,
        low_usdt: w.wallet_type === "hot" && Number(authoritative) < LOW_USDT_THRESHOLD,
        low_native: w.wallet_type === "hot" && Number(mode === "auto" && ok ? native : w.native_balance) < (NATIVE_MIN[chainU ?? ""] ?? 0),
        synced_at: nowIso,
        write_error: upErr?.message ?? null,
      };
    }));

    // ── Low-balance alert: notify admins (Telegram + audit) when any hot wallet drops below $10 USDT.
    const LOW_HOT_ALERT_THRESHOLD = 10;
    const ALERT_COOLDOWN_MIN = 60;
    const critical = results.filter(r => r.wallet_type === "hot" && Number(r.usdt) < LOW_HOT_ALERT_THRESHOLD);
    for (const r of critical) {
      try {
        // Cooldown: skip if we already alerted within the last hour for this wallet.
        const { data: recent } = await supabase
          .from("audit_logs")
          .select("id")
          .eq("event_type", "hot_wallet_low_balance")
          .gte("created_at", new Date(Date.now() - ALERT_COOLDOWN_MIN * 60_000).toISOString())
          .contains("event_details", { wallet_id: r.id })
          .limit(1);
        if (recent && recent.length > 0) continue;

        const shortAddr = (r.address || "").slice(0, 8) + "…";
        const msg = `⚠️ Hot wallet low: $${Number(r.usdt).toFixed(2)} USDT (${r.chain})\nFund ${shortAddr} immediately!\nAddress: ${r.address}`;

        // Fire-and-forget Telegram broadcast to all admin chats.
        {
          const { data: admins } = await supabase
            .from("profiles")
            .select("telegram_chat_id")
            .not("telegram_chat_id", "is", null)
            .in("id", (await supabase.from("user_roles").select("user_id").eq("role", "admin")).data?.map((x: any) => x.user_id) ?? []);
          await Promise.all((admins ?? []).map((a: any) =>
            sendTelegramMessage(a.telegram_chat_id, msg).catch((e) => console.error("telegram alert failed:", (e as Error).message))
          ));
        }

        await supabase.from("audit_logs").insert({
          event_type: "hot_wallet_low_balance",
          event_details: { wallet_id: r.id, chain: r.chain, address: r.address, usdt: r.usdt, threshold: LOW_HOT_ALERT_THRESHOLD },
          amount: r.usdt,
          source: "treasury-balances",
        });
      } catch (e) {
        console.error("[low-balance alert] failed for", r.id, (e as Error).message);
      }
    }

    return new Response(JSON.stringify({ ok: true, count: results.length, results, alerts: critical.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("[treasury-balances] fatal:", e?.message);
    return new Response(JSON.stringify({ ok: false, error: e?.message ?? "failed" }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
