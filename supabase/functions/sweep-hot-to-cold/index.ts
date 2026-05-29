// Admin-only TRC20 transfer from platform HOT wallet → COLD (Ledger).
// Uses manual signing (no tronweb). Requires admin + PIN session.

import { createClient } from "npm:@supabase/supabase-js@2";
import { secp256k1 } from "https://esm.sh/@noble/curves@1.4.0/secp256k1";
import { sha256 } from "https://esm.sh/@noble/hashes@1.4.0/sha256";
import bs58check from "https://esm.sh/bs58check@3.0.1";
import { resolveTronHotWalletPk } from "../_shared/tron-broadcast.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-admin-pin-session",
};

const USDT_TRC20 = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const HOT_TRC20  = "TUfGdNiecwpiAiwDS61oAKUBwZ9w6Y1H3z";
const COLD_TRC20 = "TA8haaYZzdpsSy2BPhYYq81xDC3xbWG1e6";

const TRONGRID_KEY = Deno.env.get("TRONGRID_API_KEY") ?? "";
const TRON_NODE = "https://api.trongrid.io";
const TRON_HEADERS: Record<string, string> = { "Content-Type": "application/json" };
if (TRONGRID_KEY) TRON_HEADERS["TRON-PRO-API-KEY"] = TRONGRID_KEY;

function b2h(b: Uint8Array): string { let s = ""; for (const x of b) s += x.toString(16).padStart(2, "0"); return s; }
function h2b(h: string): Uint8Array {
  const s = h.startsWith("0x") ? h.slice(2) : h;
  const o = new Uint8Array(s.length / 2);
  for (let i = 0; i < o.length; i++) o[i] = parseInt(s.substr(i * 2, 2), 16);
  return o;
}
function tronHex(a: string): string { return b2h(bs58check.decode(a)); }
function tron20Hex(a: string): string { return tronHex(a).slice(2); }
function signRaw(rawHex: string, priv: string): string {
  const sig = secp256k1.sign(sha256(h2b(rawHex)), h2b(priv));
  return sig.r.toString(16).padStart(64, "0")
       + sig.s.toString(16).padStart(64, "0")
       + (sig.recovery ?? 0).toString(16).padStart(2, "0");
}
async function tronPost(path: string, body: unknown): Promise<any> {
  const r = await fetch(`${TRON_NODE}${path}`, { method: "POST", headers: TRON_HEADERS, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`TronGrid ${path} → ${r.status}`);
  return await r.json();
}
async function hotUsdtBalanceBase(): Promise<bigint> {
  const r = await fetch(`${TRON_NODE}/v1/accounts/${HOT_TRC20}`, { headers: TRON_HEADERS });
  const j = await r.json();
  const acc = j?.data?.[0]; if (!acc) return 0n;
  const trc20 = acc.trc20 as Array<Record<string, string>> | undefined;
  if (!trc20) return 0n;
  for (const e of trc20) {
    const [c, v] = Object.entries(e)[0] ?? [];
    if (c === USDT_TRC20) return BigInt(v ?? "0");
  }
  return 0n;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } });

    const auth = req.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) return new Response(JSON.stringify({ error: "Unauthorized" }),
      { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const { data: claims } = await admin.auth.getUser(auth.slice(7));
    const uid = claims?.user?.id as string | undefined;
    if (!uid) return new Response(JSON.stringify({ error: "Unauthorized" }),
      { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const { data: isAdmin } = await admin.rpc("has_role", { _user_id: uid, _role: "admin" });
    if (!isAdmin) return new Response(JSON.stringify({ error: "Forbidden" }),
      { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const pin = req.headers.get("x-admin-pin-session");
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!pin || !UUID_RE.test(pin)) {
      return new Response(JSON.stringify({ error: "Admin PIN session required" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    // Validate PIN session directly (service-role client has no auth.uid(), so the
    // validate_admin_pin_session RPC would always fail). Mirror admin-retry-withdrawal.
    const { data: pinSession } = await admin
      .from("admin_pin_sessions")
      .select("user_id, expires_at")
      .eq("token", pin)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (!pinSession || pinSession.user_id !== uid) {
      return new Response(JSON.stringify({ error: "PIN session invalid or expired" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json().catch(() => ({} as any));
    const dryRun = body.dry_run === true;
    const requestedAmountUsdt = body.amount_usdt ? Number(body.amount_usdt) : null;

    const { pk: HOT_PRIV_HEX } = await resolveTronHotWalletPk(admin, { expectedAddress: HOT_TRC20 });

    const hotBalBase = await hotUsdtBalanceBase();
    const hotBalUsdt = Number(hotBalBase) / 1e6;
    let amountBase: bigint;
    if (requestedAmountUsdt) {
      if (requestedAmountUsdt <= 0) throw new Error("amount_usdt must be > 0");
      amountBase = BigInt(Math.floor(requestedAmountUsdt * 1e6));
      if (amountBase > hotBalBase) throw new Error(`requested ${requestedAmountUsdt} > hot balance ${hotBalUsdt}`);
    } else {
      amountBase = hotBalBase;
    }
    if (amountBase <= 0n) {
      return new Response(JSON.stringify({ success: true, hot_balance: hotBalUsdt, message: "Hot wallet empty — nothing to move." }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (dryRun) {
      return new Response(JSON.stringify({
        success: true, dry_run: true, hot_balance: hotBalUsdt,
        would_send_usdt: Number(amountBase) / 1e6, to: COLD_TRC20,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Build + sign + broadcast TRC20 transfer hot → cold
    const built = await tronPost("/wallet/triggersmartcontract", {
      owner_address: tronHex(HOT_TRC20),
      contract_address: tronHex(USDT_TRC20),
      function_selector: "transfer(address,uint256)",
      parameter: "0".repeat(24) + tron20Hex(COLD_TRC20) + amountBase.toString(16).padStart(64, "0"),
      fee_limit: 60_000_000,
      call_value: 0,
      visible: false,
    });
    const tx = built?.transaction;
    if (!tx?.txID || !tx?.raw_data_hex) throw new Error(`triggersmartcontract failed: ${JSON.stringify(built).slice(0, 200)}`);
    const signature = signRaw(tx.raw_data_hex, HOT_PRIV_HEX);
    const bc = await tronPost("/wallet/broadcasttransaction", { ...tx, signature: [signature] });
    if (!bc?.result) throw new Error(`broadcast failed: ${JSON.stringify(bc).slice(0, 200)}`);

    // Log to owner_withdrawals for audit trail
    await admin.from("owner_withdrawals").insert({
      chain: "TRC20", amount: Number(amountBase) / 1e6,
      to_address: COLD_TRC20, tx_hash: tx.txID, status: "broadcast",
      reviewed_by: uid,
    });
    await admin.from("audit_logs").insert({
      user_id: uid, event_type: "hot_to_cold_sweep",
      event_details: { tx_hash: tx.txID, amount_usdt: Number(amountBase) / 1e6, from: HOT_TRC20, to: COLD_TRC20 },
      amount: Number(amountBase) / 1e6, source: "edge_function",
    });

    return new Response(JSON.stringify({
      success: true, tx_hash: tx.txID,
      amount_usdt: Number(amountBase) / 1e6, from: HOT_TRC20, to: COLD_TRC20,
      explorer: `https://tronscan.org/#/transaction/${tx.txID}`,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("sweep-hot-to-cold fatal:", e?.stack ?? e?.message ?? e);
    return new Response(JSON.stringify({ error: e?.message ?? "Internal error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
