// Admin-only USDT sweep from per-user deposit addresses → platform hot wallet.
// Phase 2: TRC20 execute (gas dispense + signed transfer + confirmation).
// Other chains (ERC20/BEP20) remain scan-only until their executor ships.
//
// Manual signing flow (no tronweb):
//   1. POST /wallet/triggersmartcontract → builds raw tx (returns raw_data_hex)
//   2. sha256(raw_data_hex) → tx hash
//   3. secp256k1.sign(hash, privKey) → r|s|v (65 bytes)
//   4. POST /wallet/broadcasttransaction with signature array
//   5. Poll /wallet/gettransactioninfobyid until confirmed
//
// Security:
//   - Requires admin role + valid x-admin-pin-session
//   - Per-attempt tx_hash + balance logged in sweep_attempts
//   - Hard-cap per-run sweep count (default 100 addresses) + per-attempt timeout

import { createClient } from "npm:@supabase/supabase-js@2";
import { secp256k1 } from "https://esm.sh/@noble/curves@1.4.0/secp256k1";
import { sha256 } from "https://esm.sh/@noble/hashes@1.4.0/sha256";
import { HDKey } from "https://esm.sh/@scure/bip32@1.4.0";
import { mnemonicToSeedSync } from "https://esm.sh/@scure/bip39@1.3.0";
import bs58check from "https://esm.sh/bs58check@3.0.1";
import { resolveTronHotWalletPk } from "../_shared/tron-broadcast.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-admin-pin-session",
};

// ============== Config ==============
const USDT_ERC20 = "0xdAC17F958D2ee523a2206206994597C13D831ec7";
const USDT_BEP20 = "0x55d398326f99059fF775485246999027B3197955";
const USDT_TRC20 = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const HOT_TRC20  = "TUfGdNiecwpiAiwDS61oAKUBwZ9w6Y1H3z";

const ALCHEMY_ETH    = Deno.env.get("ALCHEMY_ETH_RPC");
const ALCHEMY_BSC    = Deno.env.get("ALCHEMY_BSC_RPC");
const TRONGRID_KEY   = Deno.env.get("TRONGRID_API_KEY") ?? "";
const HD_SEED        = Deno.env.get("HD_WALLET_MASTER_SEED") ?? "";
// HOT_PRIV_HEX resolved at runtime via resolveTronHotWalletPk (was env legacy).

const TRON_NODE = "https://api.trongrid.io";
const TRON_HEADERS: Record<string, string> = { "Content-Type": "application/json" };
if (TRONGRID_KEY) TRON_HEADERS["TRON-PRO-API-KEY"] = TRONGRID_KEY;

// Per-address gas dispense (TRX in SUN). 30 TRX is enough for one TRC20 transfer to a
// frequently-used contract (~14-27 TRX energy/bandwidth fee). 10 TRX = 10_000_000 sun.
const TRX_DISPENSE_SUN = 35_000_000n;        // 35 TRX
const MIN_TRX_FOR_USDT_SUN = 15_000_000n;    // skip dispense if address already has >=15 TRX
const TRC20_FEE_LIMIT = 60_000_000;          // 60 TRX hard cap on TRC20 transfer
const MAX_ADDRESSES_PER_RUN = 100;
const CONFIRM_POLL_MS = 3000;
const CONFIRM_MAX_TRIES = 20;                // ~60s max wait per tx

// ============== Helpers ==============
const BALANCE_OF = "0x70a08231";
function padAddr(a: string): string { return a.toLowerCase().replace(/^0x/, "").padStart(64, "0"); }
function bytesToHex(b: Uint8Array): string {
  let s = ""; for (const x of b) s += x.toString(16).padStart(2, "0"); return s;
}
function hexToBytes(h: string): Uint8Array {
  const s = h.startsWith("0x") ? h.slice(2) : h;
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
  return out;
}
async function evmUsdtBalance(rpc: string, token: string, holder: string): Promise<number> {
  const body = { jsonrpc: "2.0", id: 1, method: "eth_call",
    params: [{ to: token, data: BALANCE_OF + padAddr(holder) }, "latest"] };
  const r = await fetch(rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message ?? "rpc error");
  return Number(BigInt(j.result ?? "0x0"));
}

// ============== TRON primitives ==============
function tronAddrToHex(addr: string): string {
  const decoded = bs58check.decode(addr);          // 21 bytes incl. 0x41 prefix
  return bytesToHex(decoded);
}
function tronAddrTo20HexNoPrefix(addr: string): string {
  return tronAddrToHex(addr).slice(2);              // drop 0x41 → 20 bytes hex
}
function getSeedBytes(SEED: string): Uint8Array {
  const raw = SEED.trim();
  const hexClean = raw.replace(/^0x/i, "");
  if (/\s/.test(raw) && raw.split(/\s+/).length >= 12) return mnemonicToSeedSync(raw);
  if (/^[0-9a-fA-F]+$/.test(hexClean) && hexClean.length >= 64 && hexClean.length % 2 === 0) {
    return hexToBytes(hexClean);
  }
  const h1 = sha256(new TextEncoder().encode("DTX-HD-SEED-v1:" + raw));
  const h2 = sha256(new TextEncoder().encode("DTX-HD-SEED-v2:" + raw));
  const b = new Uint8Array(64); b.set(h1, 0); b.set(h2, 32); return b;
}
function deriveTronPrivHex(seed: string, index: number): string {
  const root = HDKey.fromMasterSeed(getSeedBytes(seed));
  const node = root.derive(`m/44'/195'/0'/0/${index}`);
  if (!node.privateKey) throw new Error("TRON derive failed");
  return bytesToHex(node.privateKey);
}
function signRawDataHex(rawDataHex: string, privHex: string): string {
  const hash = sha256(hexToBytes(rawDataHex));
  const sig = secp256k1.sign(hash, hexToBytes(privHex));
  const r = sig.r.toString(16).padStart(64, "0");
  const s = sig.s.toString(16).padStart(64, "0");
  const v = (sig.recovery ?? 0).toString(16).padStart(2, "0");
  return r + s + v;
}
async function tronGet(path: string): Promise<any> {
  const r = await fetch(`${TRON_NODE}${path}`, { headers: TRON_HEADERS });
  if (!r.ok) throw new Error(`TronGrid ${path} → ${r.status}`);
  return await r.json();
}
async function tronPost(path: string, body: unknown): Promise<any> {
  const r = await fetch(`${TRON_NODE}${path}`, { method: "POST", headers: TRON_HEADERS, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`TronGrid ${path} → ${r.status}`);
  return await r.json();
}

// USDT (TRC20) balance + TRX balance for a TRON address
async function tronUsdtBalance(holder: string): Promise<number> {
  const j = await tronGet(`/v1/accounts/${holder}`);
  const acc = j?.data?.[0]; if (!acc) return 0;
  const trc20 = acc.trc20 as Array<Record<string, string>> | undefined;
  if (!trc20) return 0;
  for (const entry of trc20) {
    const [contract, bal] = Object.entries(entry)[0] ?? [];
    if (contract === USDT_TRC20) return Number(bal);
  }
  return 0;
}
async function tronTrxBalanceSun(holder: string): Promise<bigint> {
  // /wallet/getaccount returns { balance: number (sun) } or {} if uninitialized
  const j = await tronPost(`/wallet/getaccount`, { address: tronAddrToHex(holder), visible: false });
  return BigInt(j?.balance ?? 0);
}

// Build + sign + broadcast a TRX (gas dispense) transfer from HOT wallet to user
async function sendTrx(fromHex: string, toHex: string, amountSun: bigint, privHex: string): Promise<string> {
  const built = await tronPost("/wallet/createtransaction", {
    owner_address: fromHex, to_address: toHex, amount: Number(amountSun), visible: false,
  });
  if (!built?.txID || !built?.raw_data_hex) {
    throw new Error(`createtransaction failed: ${JSON.stringify(built).slice(0, 200)}`);
  }
  const signature = signRawDataHex(built.raw_data_hex, privHex);
  const bc = await tronPost("/wallet/broadcasttransaction", { ...built, signature: [signature] });
  if (!bc?.result) throw new Error(`broadcast TRX failed: ${JSON.stringify(bc).slice(0, 200)}`);
  return built.txID as string;
}

// Build + sign + broadcast a TRC20 transfer from USER to HOT
function encodeTransferParam(toTronAddr: string, amountBase: bigint): string {
  const addr20Hex = tronAddrTo20HexNoPrefix(toTronAddr);   // 40 hex
  const addrPadded = "0".repeat(24) + addr20Hex;            // 64 hex
  const amtHex = amountBase.toString(16).padStart(64, "0"); // 64 hex
  return addrPadded + amtHex;
}
async function sendUsdtTrc20(
  ownerAddr: string, toAddr: string, amountBase: bigint, privHex: string,
): Promise<string> {
  const built = await tronPost("/wallet/triggersmartcontract", {
    owner_address: tronAddrToHex(ownerAddr),
    contract_address: tronAddrToHex(USDT_TRC20),
    function_selector: "transfer(address,uint256)",
    parameter: encodeTransferParam(toAddr, amountBase),
    fee_limit: TRC20_FEE_LIMIT,
    call_value: 0,
    visible: false,
  });
  const tx = built?.transaction;
  if (!tx?.txID || !tx?.raw_data_hex) {
    throw new Error(`triggersmartcontract failed: ${JSON.stringify(built).slice(0, 200)}`);
  }
  const signature = signRawDataHex(tx.raw_data_hex, privHex);
  const bc = await tronPost("/wallet/broadcasttransaction", { ...tx, signature: [signature] });
  if (!bc?.result) throw new Error(`broadcast USDT failed: ${JSON.stringify(bc).slice(0, 200)}`);
  return tx.txID as string;
}

async function waitForConfirmation(txId: string): Promise<boolean> {
  for (let i = 0; i < CONFIRM_MAX_TRIES; i++) {
    await new Promise((r) => setTimeout(r, CONFIRM_POLL_MS));
    try {
      const info = await tronPost("/wallet/gettransactioninfobyid", { value: txId });
      if (info?.id && info?.blockNumber) {
        const recv = info.receipt?.result;
        // Empty result for simple TRX transfers; "SUCCESS" for contracts
        if (!recv || recv === "SUCCESS") return true;
        return false;
      }
    } catch { /* keep polling */ }
  }
  return false;
}

// ============== Auth ==============
async function requireAdminWithPin(req: Request, admin: ReturnType<typeof createClient>) {
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return { error: "Unauthorized", status: 401 };
  const { data: claims } = await admin.auth.getUser(auth.slice(7));
  const uid = claims?.user?.id as string | undefined;
  if (!uid) return { error: "Unauthorized", status: 401 };
  const { data: isAdmin } = await admin.rpc("has_role", { _user_id: uid, _role: "admin" });
  if (!isAdmin) return { error: "Forbidden", status: 403 };
  const pin = req.headers.get("x-admin-pin-session");
  if (!pin) return { error: "Admin PIN session required", status: 403 };
  const { data: pinOk } = await admin.rpc("validate_admin_pin_session", { p_token: pin });
  if (!pinOk) return { error: "Invalid admin PIN session", status: 403 };
  return { uid };
}

// ============== Handler ==============
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

    const authResult = await requireAdminWithPin(req, admin);
    if ("error" in authResult) {
      return new Response(JSON.stringify({ error: authResult.error }), {
        status: authResult.status, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const adminId = authResult.uid!;

    const body = await req.json().catch(() => ({} as any));
    const mode = (body.mode === "execute" ? "execute" : "scan") as "scan" | "execute";
    const minUsdt = Math.max(0.5, Number(body.min_usdt ?? 1));
    const dryRun = body.dry_run === true;
    const requestedChains: string[] = Array.isArray(body.chains) && body.chains.length
      ? body.chains
      : ["ERC20", "BEP20", "TRC20"];
    const maxAddrs = Math.min(MAX_ADDRESSES_PER_RUN, Math.max(1, Number(body.max_addresses ?? MAX_ADDRESSES_PER_RUN)));

    // ===== Execute: TRC20 only =====
    if (mode === "execute") {
      const tronOnly = requestedChains.length === 1 && requestedChains[0] === "TRC20";
      if (!tronOnly) {
        return new Response(JSON.stringify({
          error: "Execute mode is TRC20-only in this build. Pass chains:['TRC20'].",
        }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      if (!HD_SEED) throw new Error("HD_WALLET_MASTER_SEED not configured");
    }

    // Resolve hot-wallet PK (DB-first, env fallback) only when needed.
    let HOT_PRIV_HEX = "";
    if (mode === "execute") {
      const r = await resolveTronHotWalletPk(admin, { expectedAddress: HOT_TRC20 });
      HOT_PRIV_HEX = r.pk;
    }

    // Map UI chain labels → DB chain values
    const chainMap: Record<string, string> = { ERC20: "ETH", BEP20: "BSC", TRC20: "TRON" };
    const dbChains = requestedChains.map((c) => chainMap[c]).filter(Boolean);

    const { data: addrs, error: addrErr } = await admin
      .from("user_deposit_addresses")
      .select("user_id,chain,address,derivation_index")
      .in("chain", dbChains)
      .order("created_at", { ascending: true })
      .limit(maxAddrs);
    if (addrErr) throw addrErr;

    type Attempt = {
      user_id: string; chain: string; address: string;
      usdt_balance: number; action: string; tx_hash: string | null; error: string | null;
    };
    const attempts: Attempt[] = [];
    let totalUsdtFound = 0;
    let totalWithBalance = 0;
    let totalUsdtSwept = 0;

    const hotHex = tronAddrToHex(HOT_TRC20);

    for (const row of addrs ?? []) {
      let balance = 0;
      let action = "scanned_dust";
      let txHash: string | null = null;
      let err: string | null = null;

      try {
        // ── balance probe ──
        if (row.chain === "ETH") {
          if (!ALCHEMY_ETH) throw new Error("ALCHEMY_ETH_RPC missing");
          balance = (await evmUsdtBalance(ALCHEMY_ETH, USDT_ERC20, row.address)) / 1e6;
        } else if (row.chain === "BSC") {
          if (!ALCHEMY_BSC) throw new Error("ALCHEMY_BSC_RPC missing");
          balance = (await evmUsdtBalance(ALCHEMY_BSC, USDT_BEP20, row.address)) / 1e18;
        } else if (row.chain === "TRON") {
          balance = (await tronUsdtBalance(row.address)) / 1e6;
        }
        const above = balance >= minUsdt;
        if (above) { totalWithBalance += 1; totalUsdtFound += balance; }

        // ── execute (TRC20 only, above threshold, not dry-run) ──
        if (mode === "execute" && row.chain === "TRON" && above && !dryRun) {
          if (row.derivation_index === null || row.derivation_index === undefined) {
            throw new Error("missing derivation_index");
          }
          const userPriv = deriveTronPrivHex(HD_SEED, Number(row.derivation_index));
          const userHex = tronAddrToHex(row.address);

          // 1. Dispense TRX if needed
          const trxSun = await tronTrxBalanceSun(row.address);
          if (trxSun < MIN_TRX_FOR_USDT_SUN) {
            const gasTx = await sendTrx(hotHex, userHex, TRX_DISPENSE_SUN, HOT_PRIV_HEX);
            const ok = await waitForConfirmation(gasTx);
            if (!ok) throw new Error(`gas tx ${gasTx.slice(0, 10)} not confirmed`);
          }

          // 2. Sweep USDT to hot wallet (full balance in 6-decimal base units)
          const amountBase = BigInt(Math.floor(balance * 1e6));
          if (amountBase <= 0n) throw new Error("balance rounded to 0");
          const sweepTx = await sendUsdtTrc20(row.address, HOT_TRC20, amountBase, userPriv);
          const ok2 = await waitForConfirmation(sweepTx);
          if (!ok2) throw new Error(`sweep tx ${sweepTx.slice(0, 10)} not confirmed`);

          txHash = sweepTx;
          action = "swept";
          totalUsdtSwept += balance;
        } else if (above) {
          action = "scanned_above_threshold";
        }
      } catch (e: any) {
        err = (e?.message ?? String(e)).slice(0, 300);
        action = "rpc_error";
      }

      const uiChain = row.chain === "ETH" ? "ERC20" : row.chain === "BSC" ? "BEP20" : "TRC20";
      attempts.push({
        user_id: row.user_id, chain: uiChain, address: row.address,
        usdt_balance: balance, action, tx_hash: txHash, error: err,
      });
    }

    // ── audit ──
    const { data: runRow, error: runErr } = await admin
      .from("sweep_runs")
      .insert({
        admin_id: adminId, mode, chains: requestedChains, min_usdt: minUsdt,
        total_addresses: attempts.length, total_with_balance: totalWithBalance,
        total_usdt_found: totalUsdtFound, total_usdt_swept: totalUsdtSwept,
        status: "completed",
        summary: { phase: 2, tron_only_execute: true, dry_run: dryRun, hot_wallet: HOT_TRC20 },
      })
      .select("id").single();
    if (runErr) throw runErr;

    if (attempts.length > 0) {
      for (let i = 0; i < attempts.length; i += 500) {
        const chunk = attempts.slice(i, i + 500).map((a) => ({ ...a, run_id: runRow.id }));
        await admin.from("sweep_attempts").insert(chunk);
      }
    }

    return new Response(JSON.stringify({
      success: true, run_id: runRow.id, mode, dry_run: dryRun,
      total_addresses: attempts.length, total_with_balance: totalWithBalance,
      total_usdt_found: Number(totalUsdtFound.toFixed(6)),
      total_usdt_swept: Number(totalUsdtSwept.toFixed(6)),
      attempts: attempts.filter((a) => a.usdt_balance >= minUsdt || a.error).slice(0, 200),
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("sweep-user-deposits-to-hot fatal:", e?.stack ?? e?.message ?? e);
    return new Response(JSON.stringify({ error: e?.message ?? "Internal error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
