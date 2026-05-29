// Scheduled scanner: iterate ALL users' ETH/BSC deposit addresses, detect
// new USDT Transfer logs, credit casino balances. Service-role only.
//
// Compatible with Alchemy free tier (10-block range max for eth_getLogs):
// scans in 10-block chunks per chain, persisting `last_scanned_block` in
// public.deposit_scan_state. Up to MAX_CHUNKS chunks per run.
// Idempotent via UNIQUE(tx_hash) on crypto_deposits.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const USDT = {
  ETH: { contract: "0xdac17f958d2ee523a2206206994597c13d831ec7", decimals: 6,  rpcEnv: "ALCHEMY_ETH_RPC" },
  BSC: { contract: "0x55d398326f99059ff775485246999027b3197955", decimals: 18, rpcEnv: "ALCHEMY_BSC_RPC" },
} as const;

type ChainKey = keyof typeof USDT;

const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const REQ_CONF = 12n;
const CHUNK = 10n;          // Alchemy free tier max range
const MAX_CHUNKS = 30;      // up to 300 blocks per chain per run
const INITIAL_LOOKBACK = 200n; // first ever run: scan last 200 blocks
const ADDR_BATCH = 25;

async function rpc(url: string, method: string, params: unknown[]) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(`${method}: ${json.error.message || JSON.stringify(json.error)}`);
  return json.result;
}

const hexToBigInt = (h: string): bigint => (!h || h === "0x" ? 0n : BigInt(h));

async function processLogs(
  admin: ReturnType<typeof createClient>,
  chain: ChainKey,
  decimals: number,
  headNum: bigint,
  addrToUser: Map<string, string>,
  logs: Array<{ transactionHash: string; data: string; blockNumber: string; topics: string[] }>,
): Promise<{ credited: number; errors: string[] }> {
  const out = { credited: 0, errors: [] as string[] };
  const divisor = 10n ** BigInt(decimals);
  for (const log of logs) {
    try {
      const blockNum = hexToBigInt(log.blockNumber);
      if (headNum - blockNum < REQ_CONF) continue;

      const toTopic = log.topics?.[2] || "";
      const toAddr = "0x" + toTopic.slice(-40).toLowerCase();
      const userId = addrToUser.get(toAddr);
      if (!userId) continue;

      const raw = hexToBigInt(log.data);
      const whole = raw / divisor;
      const frac  = raw % divisor;
      const fracStr = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
      const amountStr = fracStr.length > 0 ? `${whole}.${fracStr}` : whole.toString();
      const amountNum = parseFloat(amountStr);
      if (!(amountNum > 0)) continue;

      const { data: inserted, error: insErr } = await admin
        .from("crypto_deposits")
        .insert({
          user_id: userId,
          chain,
          deposit_address: toAddr,
          amount: amountNum,
          tx_hash: log.transactionHash,
          status: "pending",
          confirmed_at: new Date().toISOString(),
        })
        .select("id")
        .maybeSingle();

      let depositId = inserted?.id as string | undefined;
      if (insErr) {
        const code = (insErr as any).code || "";
        const isDup = code === "23505" || /duplicate key|unique/i.test(insErr.message);
        if (!isDup) {
          out.errors.push(`${log.transactionHash.slice(0,10)}: ${insErr.message}`);
          continue;
        }
        // Recovery path: previous run may have inserted but failed to credit.
        const { data: existing } = await admin
          .from("crypto_deposits")
          .select("id,status")
          .eq("tx_hash", log.transactionHash)
          .maybeSingle();
        if (!existing || existing.status === "credited") continue;
        depositId = existing.id;
      }
      if (!depositId) continue;

      const { error: credErr } = await admin.rpc("update_casino_balance", {
        p_user_id: userId,
        p_amount: amountNum,
        p_type: "deposit",
        p_reference_id: depositId,
        p_description: `On-chain ${chain} USDT deposit ${log.transactionHash.slice(0, 10)}…`,
      });
      if (credErr) {
        // Leave row as pending — next run will retry via recovery path.
        out.errors.push(`credit ${log.transactionHash.slice(0,10)}: ${credErr.message}`);
        continue;
      }
      await admin
        .from("crypto_deposits")
        .update({ status: "credited", credited_at: new Date().toISOString() })
        .eq("id", depositId);
      out.credited += 1;
    } catch (e: any) {
      out.errors.push(e?.message || String(e));
    }
  }
  return out;
}

async function scanChain(
  admin: ReturnType<typeof createClient>,
  chain: ChainKey,
  rows: Array<{ user_id: string; address: string }>,
): Promise<{ chain: ChainKey; from: string; to: string; credited: number; addresses: number; errors: string[] }> {
  const cfg = USDT[chain];
  const out = { chain, from: "", to: "", credited: 0, addresses: rows.length, errors: [] as string[] };
  const rpcUrl = Deno.env.get(cfg.rpcEnv);
  if (!rpcUrl) { out.errors.push(`${cfg.rpcEnv} not configured`); return out; }
  if (rows.length === 0) return out;

  const head = await rpc(rpcUrl, "eth_blockNumber", []);
  const headNum = hexToBigInt(head);

  // Determine cursor
  const { data: stateRow } = await admin
    .from("deposit_scan_state")
    .select("last_scanned_block")
    .eq("chain", chain)
    .maybeSingle();

  let cursor: bigint;
  if (stateRow?.last_scanned_block && BigInt(stateRow.last_scanned_block) > 0n) {
    cursor = BigInt(stateRow.last_scanned_block) + 1n;
  } else {
    cursor = headNum > INITIAL_LOOKBACK ? headNum - INITIAL_LOOKBACK : 0n;
  }
  // Don't scan past head
  if (cursor > headNum) cursor = headNum;
  out.from = cursor.toString();

  const addrToUser = new Map<string, string>();
  for (const r of rows) addrToUser.set(r.address.toLowerCase(), r.user_id);
  const paddedTos = rows.map(r => "0x" + r.address.slice(2).toLowerCase().padStart(64, "0"));

  // Walk in 10-block windows, max MAX_CHUNKS per run
  let chunksRun = 0;
  let scanTo = cursor;
  while (chunksRun < MAX_CHUNKS && cursor <= headNum) {
    const to = cursor + CHUNK - 1n > headNum ? headNum : cursor + CHUNK - 1n;
    // Address-batch loop (25 at a time per call)
    for (let i = 0; i < paddedTos.length; i += ADDR_BATCH) {
      const batch = paddedTos.slice(i, i + ADDR_BATCH);
      try {
        const logs = await rpc(rpcUrl, "eth_getLogs", [{
          fromBlock: "0x" + cursor.toString(16),
          toBlock: "0x" + to.toString(16),
          address: cfg.contract,
          topics: [TRANSFER_TOPIC, null, batch],
        }]) as any[];
        if (logs?.length) {
          const r = await processLogs(admin, chain, cfg.decimals, headNum, addrToUser, logs);
          out.credited += r.credited;
          out.errors.push(...r.errors);
        }
      } catch (e: any) {
        out.errors.push(`getLogs ${chain} ${cursor}-${to} batch${i}: ${e?.message || e}`);
      }
    }
    scanTo = to;
    cursor = to + 1n;
    chunksRun++;
  }
  out.to = scanTo.toString();

  // Persist cursor (only the part safely past confirmation buffer)
  const safeCursor = scanTo > REQ_CONF ? scanTo - REQ_CONF : 0n;
  await admin.from("deposit_scan_state").upsert({
    chain,
    last_scanned_block: Number(safeCursor),
    updated_at: new Date().toISOString(),
  });

  return out;
}

// =========== TRON / TRC-20 USDT scanner via TronGrid ===========
// Scans every per-user HD-derived TRC20 deposit address and auto-credits
// matching incoming USDT transfers to the owning user's casino wallet.
const TRON_USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const TRON_CONF_MS = 60_000;
const TRON_PER_ADDR_LIMIT = 50;

async function scanTronChain(
  admin: ReturnType<typeof createClient>,
  rows: Array<{ user_id: string; address: string }>,
): Promise<{ chain: "TRON"; from: string; to: string; credited: number; addresses: number; errors: string[] }> {
  const out = { chain: "TRON" as const, from: "", to: "", credited: 0, addresses: rows.length, errors: [] as string[] };
  if (rows.length === 0) return out;

  const apiKey = Deno.env.get("TRONGRID_API_KEY") ?? "";
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers["TRON-PRO-API-KEY"] = apiKey;

  const { data: stateRow } = await admin
    .from("deposit_scan_state")
    .select("last_scanned_block")
    .eq("chain", "TRON")
    .maybeSingle();
  const cursorMs = stateRow?.last_scanned_block && Number(stateRow.last_scanned_block) > 0
    ? Number(stateRow.last_scanned_block)
    : Date.now() - 7 * 24 * 3600 * 1000;
  out.from = String(cursorMs);

  let maxTs = cursorMs;
  const now = Date.now();

  for (const r of rows) {
    try {
      const url = `https://api.trongrid.io/v1/accounts/${r.address}/transactions/trc20?only_to=true&contract_address=${TRON_USDT_CONTRACT}&min_timestamp=${cursorMs}&limit=${TRON_PER_ADDR_LIMIT}`;
      const res = await fetch(url, { headers });
      if (!res.ok) { out.errors.push(`${r.address.slice(0,8)}: TronGrid ${res.status}`); continue; }
      const json = await res.json() as { data?: any[] };
      if (!json.data || json.data.length === 0) continue;

      for (const tx of json.data) {
        try {
          if (tx.type !== "Transfer") continue;
          if ((tx.to ?? "").toLowerCase() !== r.address.toLowerCase()) continue;
          const contract = (tx.token_info?.address ?? "").toLowerCase();
          if (contract !== TRON_USDT_CONTRACT.toLowerCase()) continue;

          const decimals = Number(tx.token_info?.decimals ?? 6);
          const raw = BigInt(tx.value ?? "0");
          const divisor = 10n ** BigInt(decimals);
          const whole = raw / divisor;
          const frac = raw % divisor;
          const fracStr = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
          const amountNum = parseFloat(fracStr.length > 0 ? `${whole}.${fracStr}` : whole.toString());
          if (!(amountNum > 0)) continue;

          const ts = Number(tx.block_timestamp ?? 0);
          if (!ts || now - ts < TRON_CONF_MS) continue;
          if (ts > maxTs) maxTs = ts;

          const { data: inserted, error: insErr } = await admin
            .from("crypto_deposits")
            .insert({
              user_id: r.user_id,
              chain: "TRON",
              deposit_address: r.address,
              amount: amountNum,
              tx_hash: tx.transaction_id,
              status: "pending",
              confirmed_at: new Date(ts).toISOString(),
            })
            .select("id")
            .maybeSingle();

          let depositId = inserted?.id as string | undefined;
          if (insErr) {
            const code = (insErr as any).code || "";
            const isDup = code === "23505" || /duplicate key|unique/i.test(insErr.message);
            if (!isDup) {
              out.errors.push(`${String(tx.transaction_id).slice(0,10)}: ${insErr.message}`);
              continue;
            }
            // Recovery path: prior run may have inserted but failed to credit.
            const { data: existing } = await admin
              .from("crypto_deposits")
              .select("id,status")
              .eq("tx_hash", tx.transaction_id)
              .maybeSingle();
            if (!existing || existing.status === "credited") continue;
            depositId = existing.id;
          }
          if (!depositId) continue;

          const { error: credErr } = await admin.rpc("update_casino_balance", {
            p_user_id: r.user_id,
            p_amount: amountNum,
            p_type: "deposit",
            p_reference_id: depositId,
            p_description: `On-chain TRON USDT deposit ${String(tx.transaction_id).slice(0,10)}…`,
          });
          if (credErr) {
            // Row stays pending — recovered on next scan.
            out.errors.push(`credit ${String(tx.transaction_id).slice(0,10)}: ${credErr.message}`);
            continue;
          }
          await admin
            .from("crypto_deposits")
            .update({ status: "credited", credited_at: new Date().toISOString() })
            .eq("id", depositId);
          out.credited += 1;
        } catch (e: any) {
          out.errors.push(`tx: ${e?.message || e}`);
        }
      }
    } catch (e: any) {
      out.errors.push(`${r.address.slice(0,8)}: ${e?.message || e}`);
    }
  }

  out.to = String(maxTs);
  const safeCursor = Math.max(0, maxTs - TRON_CONF_MS);
  await admin.from("deposit_scan_state").upsert({
    chain: "TRON",
    last_scanned_block: safeCursor,
    updated_at: new Date().toISOString(),
  });

  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // Auth: require CRON_SECRET (service-role JWT also accepted) before doing any work
  const cronSecret = Deno.env.get("CRON_SECRET");
  const serviceKeyEnv = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerSecret = req.headers.get("x-cron-secret") ?? "";
  const ok =
    (!!cronSecret && (headerSecret === cronSecret || bearer === cronSecret)) ||
    (!!serviceKeyEnv && bearer === serviceKeyEnv);
  if (!ok) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = serviceKeyEnv;
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

    const { data: addrs, error: addrErr } = await admin
      .from("user_deposit_addresses")
      .select("user_id, chain, address")
      .in("chain", ["ETH", "BSC", "TRON"]);
    if (addrErr) throw addrErr;

    const eth = (addrs || []).filter(a => a.chain === "ETH");
    const bsc = (addrs || []).filter(a => a.chain === "BSC");
    const tron = (addrs || []).filter(a => a.chain === "TRON");

    const [ethRes, bscRes, tronRes] = await Promise.all([
      scanChain(admin, "ETH", eth),
      scanChain(admin, "BSC", bsc),
      scanTronChain(admin, tron),
    ]);

    const totalCredited = ethRes.credited + bscRes.credited + tronRes.credited;
    console.log(`cron-scan-deposits: eth=${eth.length} bsc=${bsc.length} tron=${tron.length} credited=${totalCredited}`);

    return new Response(
      JSON.stringify({ success: true, totalCredited, results: [ethRes, bscRes, tronRes], ts: new Date().toISOString() }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e: any) {
    console.error("cron-scan-deposits error:", e?.stack || e?.message || e);
    return new Response(JSON.stringify({ error: e?.message || "Internal error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
