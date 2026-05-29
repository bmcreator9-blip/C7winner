// Scan blockchain for incoming USDT deposits to the caller's derived addresses
// and credit their casino wallet. Supports ETH (ERC-20) and BSC (BEP-20).
// Idempotent via UNIQUE(tx_hash) on crypto_deposits.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// USDT contract addresses (lowercased)
const USDT = {
  ETH: { contract: "0xdac17f958d2ee523a2206206994597c13d831ec7", decimals: 6,  rpcEnv: "ALCHEMY_ETH_RPC" },
  BSC: { contract: "0x55d398326f99059ff775485246999027b3197955", decimals: 18, rpcEnv: "ALCHEMY_BSC_RPC" },
} as const;

type ChainKey = keyof typeof USDT;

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

function hexToBigInt(h: string): bigint {
  if (!h || h === "0x") return 0n;
  return BigInt(h);
}

async function scanChain(
  admin: ReturnType<typeof createClient>,
  userId: string,
  chain: ChainKey,
  address: string,
): Promise<{ chain: ChainKey; found: number; credited: number; errors: string[] }> {
  const cfg = USDT[chain];
  const rpcUrl = Deno.env.get(cfg.rpcEnv);
  const result = { chain, found: 0, credited: 0, errors: [] as string[] };
  if (!rpcUrl) { result.errors.push(`${cfg.rpcEnv} not configured`); return result; }

  // Look back ~last 5000 blocks (~17h on ETH, ~4h on BSC). Cheap & bounded.
  const head = await rpc(rpcUrl, "eth_blockNumber", []);
  const headNum = hexToBigInt(head);
  const fromBlock = headNum - 5000n > 0n ? headNum - 5000n : 0n;

  // ERC-20 Transfer(address,address,uint256) topic + padded "to" address as topic[2]
  const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const paddedTo = "0x" + address.slice(2).toLowerCase().padStart(64, "0");

  const logs = await rpc(rpcUrl, "eth_getLogs", [{
    fromBlock: "0x" + fromBlock.toString(16),
    toBlock: "latest",
    address: cfg.contract,
    topics: [TRANSFER_TOPIC, null, paddedTo],
  }]) as Array<{ transactionHash: string; data: string; blockNumber: string }>;

  if (!logs || logs.length === 0) return result;
  result.found = logs.length;

  // Need ~12 confirmations on ETH, ~15 on BSC for safety. Use 12 for both.
  const REQ_CONF = 12n;
  const divisor = 10n ** BigInt(cfg.decimals);

  for (const log of logs) {
    try {
      const blockNum = hexToBigInt(log.blockNumber);
      const confirmations = headNum - blockNum;
      if (confirmations < REQ_CONF) continue; // wait for more confs

      const raw = hexToBigInt(log.data);
      // Convert to numeric USDT (stablecoin → 1:1 USDT casino balance)
      // Use string division to keep precision: integer / 10^decimals as decimal string.
      const whole = raw / divisor;
      const frac  = raw % divisor;
      const fracStr = frac.toString().padStart(cfg.decimals, "0").replace(/0+$/, "");
      const amountStr = fracStr.length > 0 ? `${whole}.${fracStr}` : whole.toString();
      const amountNum = parseFloat(amountStr);
      if (!(amountNum > 0)) continue;

      // Insert deposit row (idempotent on tx_hash); credit AFTER successful balance update.
      const { data: inserted, error: insErr } = await admin
        .from("crypto_deposits")
        .insert({
          user_id: userId,
          chain,
          deposit_address: address,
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
          result.errors.push(`${log.transactionHash.slice(0,10)}: ${insErr.message}`);
          continue;
        }
        // Recover: prior run may have inserted but failed to credit.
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
        p_description: `On-chain ${chain} USDT deposit ${log.transactionHash.slice(0,10)}…`,
      });
      if (credErr) {
        result.errors.push(`credit ${log.transactionHash.slice(0,10)}: ${credErr.message}`);
        continue;
      }
      await admin
        .from("crypto_deposits")
        .update({ status: "credited", credited_at: new Date().toISOString() })
        .eq("id", depositId);
      result.credited += 1;
    } catch (e: any) {
      result.errors.push(e?.message || String(e));
    }
  }
  return result;
}

// =========== TRON / TRC-20 USDT scanner via TronGrid ===========
const TRON_USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

async function scanTronUser(
  admin: ReturnType<typeof createClient>,
  userId: string,
  address: string,
): Promise<{ chain: "TRON"; found: number; credited: number; errors: string[] }> {
  const out = { chain: "TRON" as const, found: 0, credited: 0, errors: [] as string[] };
  const apiKey = Deno.env.get("TRONGRID_API_KEY") ?? "";
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers["TRON-PRO-API-KEY"] = apiKey;

  // Lookback 7d for on-demand manual scan
  const minTs = Date.now() - 7 * 24 * 3600 * 1000;
  const url = `https://api.trongrid.io/v1/accounts/${address}/transactions/trc20?only_to=true&contract_address=${TRON_USDT_CONTRACT}&min_timestamp=${minTs}&limit=50`;

  try {
    const res = await fetch(url, { headers });
    if (!res.ok) { out.errors.push(`TronGrid ${res.status}`); return out; }
    const json = await res.json() as { data?: any[] };
    if (!json.data) return out;
    out.found = json.data.length;
    const now = Date.now();

    for (const tx of json.data) {
      try {
        if (tx.type !== "Transfer") continue;
        if ((tx.to ?? "").toLowerCase() !== address.toLowerCase()) continue;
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
        if (!ts || now - ts < 60_000) continue; // wait 60s

        const { data: inserted, error: insErr } = await admin
          .from("crypto_deposits")
          .insert({
            user_id: userId,
            chain: "TRON",
            deposit_address: address,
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
          p_user_id: userId,
          p_amount: amountNum,
          p_type: "deposit",
          p_reference_id: depositId,
          p_description: `On-chain TRON USDT deposit ${String(tx.transaction_id).slice(0,10)}…`,
        });
        if (credErr) {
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
    out.errors.push(e?.message || String(e));
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    // Verify the JWT signature by hitting Supabase Auth — getClaims() only decodes locally
    // and would let an attacker forge an alg:none token with any victim's sub.
    const { data: userData, error: userErr } = await admin.auth.getUser(authHeader.slice(7));
    const userId = userData?.user?.id;
    if (userErr || !userId) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Cheap rate-limit so users don't hammer RPCs (max 10 scans / 5 min)
    const { data: ok } = await admin.rpc("check_rate_limit", {
      _user_id: userId, _action_type: "scan_deposits", _max_attempts: 10, _window_minutes: 5,
    });
    if (ok === false) {
      return new Response(JSON.stringify({ error: "Too many scans. Try again in a few minutes." }), {
        status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: addrs, error: addrErr } = await admin
      .from("user_deposit_addresses")
      .select("chain, address")
      .eq("user_id", userId)
      .in("chain", ["ETH", "BSC", "TRON"]);
    if (addrErr) throw addrErr;
    if (!addrs || addrs.length === 0) {
      return new Response(JSON.stringify({ success: true, results: [], message: "No deposit addresses yet" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results = await Promise.all(
      addrs.map((a) => a.chain === "TRON"
        ? scanTronUser(admin, userId, a.address)
        : scanChain(admin, userId, a.chain as ChainKey, a.address)),
    );

    const totalCredited = results.reduce((s, r) => s + r.credited, 0);
    return new Response(JSON.stringify({ success: true, totalCredited, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("scan-user-deposits error:", e?.stack || e?.message || e);
    return new Response(JSON.stringify({ error: e?.message || "Internal error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
