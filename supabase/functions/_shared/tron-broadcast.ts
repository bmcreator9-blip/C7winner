// Shared TRC20 USDT broadcaster — fetch-based, no tronweb dep.
// Implements TriggerSmartContract → sign(SHA256(raw_data)) with secp256k1 → BroadcastTransaction.

export async function broadcastTrc20Usdt(opts: {
  privateKeyHex: string;
  toAddress: string; // base58 TRON address
  amountUsdt: number;
}): Promise<{ txid: string }> {
  const { secp256k1 } = await import("https://esm.sh/@noble/curves@1.4.0/secp256k1");
  const { sha256 } = await import("https://esm.sh/@noble/hashes@1.4.0/sha256");
  const { keccak_256 } = await import("https://esm.sh/@noble/hashes@1.4.0/sha3");

  const USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
  const TRONGRID = "https://api.trongrid.io";
  const apiKey = Deno.env.get("TRONGRID_API_KEY") ?? "";
  const tronHeaders: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) tronHeaders["TRON-PRO-API-KEY"] = apiKey;

  const pkClean = opts.privateKeyHex.replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(pkClean)) {
    throw new Error("PLATFORM_TRON_PRIVATE_KEY must be 32-byte hex (64 chars)");
  }

  const pubKey = secp256k1.getPublicKey(pkClean, false);
  const addrBytes = new Uint8Array(21);
  addrBytes[0] = 0x41;
  addrBytes.set(keccak_256(pubKey.slice(1)).slice(-20), 1);
  const ownerHex = bytesToHex(addrBytes);

  const amountUnits = BigInt(Math.round(opts.amountUsdt * 1_000_000));
  const amountHex = amountUnits.toString(16).padStart(64, "0");

  const toHex = base58CheckToHex(opts.toAddress);
  if (!toHex.startsWith("41") || toHex.length !== 42) {
    throw new Error(`Invalid TRON address: ${opts.toAddress}`);
  }
  const toParam = "000000000000000000000000" + toHex.slice(2);

  async function triggerOnce(headers: Record<string,string>) {
    return await fetch(`${TRONGRID}/wallet/triggersmartcontract`, {
      method: "POST", headers,
      body: JSON.stringify({
        owner_address: ownerHex,
        contract_address: base58CheckToHex(USDT_CONTRACT),
        function_selector: "transfer(address,uint256)",
        parameter: toParam + amountHex,
        fee_limit: 250_000_000,
        call_value: 0,
      }),
    });
  }
  let trigger = await triggerOnce(tronHeaders);
  let triggerJson = await trigger.json();
  // Fall back to anonymous if API key is rejected
  if (triggerJson?.Error && /ApiKey/i.test(String(triggerJson.Error))) {
    console.warn("[tron-broadcast] TRONGRID_API_KEY rejected, retrying anonymously");
    const anon = { "Content-Type": "application/json" };
    trigger = await triggerOnce(anon);
    triggerJson = await trigger.json();
    // Use anon headers for the broadcast call too
    for (const k of Object.keys(tronHeaders)) delete tronHeaders[k];
    Object.assign(tronHeaders, anon);
  }
  if (!trigger.ok || !triggerJson.transaction) {
    const reason = triggerJson?.result?.message
      ? safeHexDecode(triggerJson.result.message)
      : (triggerJson?.Error ?? JSON.stringify(triggerJson).slice(0, 300));
    throw new Error(`TronGrid triggersmartcontract failed: ${reason}`);
  }
  const tx = triggerJson.transaction;

  const rawBytes = hexToBytes(tx.raw_data_hex);
  const msgHash = sha256(rawBytes);
  const sig = secp256k1.sign(msgHash, pkClean, { lowS: true });
  const sigBytes = new Uint8Array(65);
  sigBytes.set(hexToBytes(sig.toCompactHex()), 0);
  sigBytes[64] = sig.recovery ?? 0;
  tx.signature = [bytesToHex(sigBytes)];

  const broadcast = await fetch(`${TRONGRID}/wallet/broadcasttransaction`, {
    method: "POST",
    headers: tronHeaders,
    body: JSON.stringify(tx),
  });
  const bjson = await broadcast.json();
  if (!broadcast.ok || !bjson.result) {
    // TronGrid hex-encodes the human-readable reason in `message`
    const reason = bjson?.message ? safeHexDecode(bjson.message) : JSON.stringify(bjson).slice(0, 300);
    const code = bjson?.code ?? "UNKNOWN";
    throw new Error(`TronGrid broadcast failed [${code}]: ${reason}`);
  }
  return { txid: bjson.txid || tx.txID };
}

function safeHexDecode(hex: string): string {
  try {
    const clean = hex.replace(/^0x/, "");
    if (!/^[0-9a-fA-F]+$/.test(clean)) return hex;
    const bytes = hexToBytes(clean);
    return new TextDecoder().decode(bytes);
  } catch {
    return hex;
  }
}

export async function pkToTronAddress(privateKeyHex: string): Promise<string> {
  const { secp256k1 } = await import("https://esm.sh/@noble/curves@1.4.0/secp256k1");
  const { keccak_256 } = await import("https://esm.sh/@noble/hashes@1.4.0/sha3");
  const pk = privateKeyHex.replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(pk)) throw new Error("Invalid TRON private key");
  const pubKey = secp256k1.getPublicKey(pk, false);
  const addr = new Uint8Array(21);
  addr[0] = 0x41;
  addr.set(keccak_256(pubKey.slice(1)).slice(-20), 1);
  return hexToBase58Check(bytesToHex(addr));
}

/**
 * Resolve the TRON hot wallet private key.
 * Priority:
 *   1) Encrypted key from `platform_wallet_keys` (chain='TRON'), decrypted
 *      with PLATFORM_WALLET_ENCRYPTION_KEY. Verifies derived address matches
 *      the stored `wallet_address`. This is the source of truth.
 *   2) Fallback: PLATFORM_TRON_PRIVATE_KEY env secret (legacy).
 *
 * Throws if the resolved key does not match `expectedAddress` (when given).
 */
export async function resolveTronHotWalletPk(
  sb: any,
  opts: { expectedAddress?: string } = {},
): Promise<{ pk: string; address: string; source: "db" | "env" }> {
  // ---- 1) DB-encrypted key ----
  try {
    const encSecret = Deno.env.get("PLATFORM_WALLET_ENCRYPTION_KEY");
    if (encSecret && encSecret.length >= 32) {
      const { data: row } = await sb
        .from("platform_wallet_keys")
        .select("wallet_address, encrypted_private_key")
        .eq("chain", "TRON")
        .maybeSingle();
      if (row?.encrypted_private_key && row?.wallet_address) {
        const pk = await decryptPk(row.encrypted_private_key, encSecret);
        const derived = await pkToTronAddress(pk);
        if (derived !== row.wallet_address) {
          throw new Error(
            `DB hot wallet PK mismatch: derived ${derived} != stored ${row.wallet_address}`,
          );
        }
        if (opts.expectedAddress && derived !== opts.expectedAddress) {
          throw new Error(
            `Hot wallet mismatch: derived ${derived} != expected ${opts.expectedAddress}`,
          );
        }
        console.log("[tron-broadcast] hot wallet from DB:", derived);
        return { pk, address: derived, source: "db" };
      }
    }
  } catch (e) {
    console.error("[tron-broadcast] DB key load failed:", (e as Error).message);
    // fall through to env fallback
  }

  // ---- 2) Env fallback ----
  const envPk = (Deno.env.get("PLATFORM_TRON_PRIVATE_KEY") ?? "").trim();
  if (!envPk) throw new Error("No TRON hot wallet key available (DB empty and env unset)");
  const derived = await pkToTronAddress(envPk);
  if (opts.expectedAddress && derived !== opts.expectedAddress) {
    throw new Error(
      `Env PLATFORM_TRON_PRIVATE_KEY derives to ${derived} but expected ${opts.expectedAddress}`,
    );
  }
  console.log("[tron-broadcast] hot wallet from env:", derived);
  return { pk: envPk, address: derived, source: "env" };
}

async function decryptPk(payload: string, secret: string): Promise<string> {
  const [ivHex, ctHex] = payload.split(":");
  if (!ivHex || !ctHex) throw new Error("Invalid encrypted_private_key format");
  const enc = new TextEncoder();
  const rawKey = await crypto.subtle.digest("SHA-256", enc.encode(secret));
  const key = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["decrypt"]);
  const iv = hexToBytes(ivHex);
  const ct = hexToBytes(ctHex);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(pt).trim();
}

/**
 * Fetch the hot wallet's USDT (TRC20) and native TRX balance from TronGrid.
 * Works without TRONGRID_API_KEY (anonymous), uses key if present.
 */
export async function getTronBalances(address: string): Promise<{ usdt: number; trx: number }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const apiKey = Deno.env.get("TRONGRID_API_KEY") ?? "";
  if (apiKey) headers["TRON-PRO-API-KEY"] = apiKey;
  const USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
  const r = await fetch(`https://api.trongrid.io/v1/accounts/${address}`, { headers });
  if (!r.ok) throw new Error(`TronGrid balance fetch ${r.status}`);
  const j = await r.json();
  const acct = Array.isArray(j?.data) && j.data[0] ? j.data[0] : null;
  const trx = acct?.balance ? Number(acct.balance) / 1_000_000 : 0;
  let usdt = 0;
  if (Array.isArray(acct?.trc20)) {
    for (const e of acct.trc20) {
      const raw = e?.[USDT_CONTRACT];
      if (raw != null) usdt = Number(raw) / 1_000_000;
    }
  }
  return { usdt, trx };
}

export function isValidTronAddress(addr: string): boolean {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr)) return false;
  try {
    const hex = base58CheckToHex(addr);
    return hex.startsWith("41") && hex.length === 42;
  } catch {
    return false;
  }
}

function bytesToHex(b: Uint8Array): string {
  return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/, "");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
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
  let leading = 0;
  for (const ch of b58) { if (ch === "1") leading++; else break; }
  const padded = "00".repeat(leading) + hex;
  return padded.slice(0, padded.length - 8);
}

async function hexToBase58Check(hex: string): Promise<string> {
  const { sha256 } = await import("https://esm.sh/@noble/hashes@1.4.0/sha256");
  const bytes = hexToBytes(hex);
  const checksum = sha256(sha256(bytes)).slice(0, 4);
  const full = new Uint8Array(bytes.length + 4);
  full.set(bytes, 0); full.set(checksum, bytes.length);
  // Base58 encode
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let num = 0n;
  for (const b of full) num = num * 256n + BigInt(b);
  let out = "";
  while (num > 0n) { out = ALPHABET[Number(num % 58n)] + out; num = num / 58n; }
  for (const b of full) { if (b === 0) out = "1" + out; else break; }
  return out;
}
