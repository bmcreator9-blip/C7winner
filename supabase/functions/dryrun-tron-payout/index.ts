// Admin dry-run: builds + signs a TRC20 USDT transfer but does NOT broadcast.
// Returns txID, raw_data_hex, signature, from, to, amount for verification.

import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { resolveTronHotWalletPk } from "../_shared/tron-broadcast.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

    // Auth: admin + PIN
    const auth = req.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) throw Object.assign(new Error("Unauthorized"), { status: 401 });
    const { data: claims } = await admin.auth.getUser(auth.slice(7));
    const uid = claims?.user?.id as string | undefined;
    if (!uid) throw Object.assign(new Error("Unauthorized"), { status: 401 });
    const { data: isAdmin } = await admin.rpc("has_role", { _user_id: uid, _role: "admin" });
    if (!isAdmin) throw Object.assign(new Error("Forbidden"), { status: 403 });
    const pin = req.headers.get("x-admin-pin-session");
    if (!pin) throw Object.assign(new Error("Admin PIN session required"), { status: 403 });
    const { data: pinOk } = await admin.rpc("validate_admin_pin_session", { p_token: pin });
    if (!pinOk) throw Object.assign(new Error("Invalid admin PIN session"), { status: 403 });

    const body = await req.json().catch(() => ({} as any));
    const amount = Number(body.amount);
    const toAddress = String(body.to_address ?? "").trim();
    if (!amount || amount <= 0 || amount > 100000) throw new Error("Invalid amount (0 < amount ≤ 100000)");
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(toAddress)) throw new Error("Invalid TRON address");

    // Import crypto primitives
    const { secp256k1 } = await import("https://esm.sh/@noble/curves@1.4.0/secp256k1");
    const { sha256 } = await import("https://esm.sh/@noble/hashes@1.4.0/sha256");
    const { keccak_256 } = await import("https://esm.sh/@noble/hashes@1.4.0/sha3");

    const { pk } = await resolveTronHotWalletPk(admin, { expectedAddress: "TUfGdNiecwpiAiwDS61oAKUBwZ9w6Y1H3z" });

    // Derive owner address from private key
    const pubKey = secp256k1.getPublicKey(pk, false);
    const addrBytes = new Uint8Array(21);
    addrBytes[0] = 0x41;
    addrBytes.set(keccak_256(pubKey.slice(1)).slice(-20), 1);
    const ownerHex = bytesToHex(addrBytes);

    // Encode TRC20 transfer(address,uint256)
    const USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
    const toHex = base58CheckToHex(toAddress);
    const toParam = "000000000000000000000000" + toHex.slice(2); // strip 41 prefix
    const amountUnits = BigInt(Math.round(amount * 1_000_000));
    const amountHex = amountUnits.toString(16).padStart(64, "0");

    const tronHeaders: Record<string, string> = { "Content-Type": "application/json" };
    const apiKey = Deno.env.get("TRONGRID_API_KEY") ?? "";
    if (apiKey) tronHeaders["TRON-PRO-API-KEY"] = apiKey;

    // Build transaction (NOT broadcast)
    const trigger = await fetch("https://api.trongrid.io/wallet/triggersmartcontract", {
      method: "POST",
      headers: tronHeaders,
      body: JSON.stringify({
        owner_address: ownerHex,
        contract_address: base58CheckToHex(USDT_CONTRACT),
        function_selector: "transfer(address,uint256)",
        parameter: toParam + amountHex,
        fee_limit: 60_000_000,
        call_value: 0,
      }),
    });
    const triggerJson = await trigger.json();
    if (!trigger.ok || !triggerJson.transaction) {
      throw new Error(`TronGrid triggersmartcontract failed: ${JSON.stringify(triggerJson).slice(0, 300)}`);
    }
    const tx = triggerJson.transaction;

    // Sign (but do NOT broadcast)
    const rawBytes = hexToBytes(tx.raw_data_hex);
    const msgHash = sha256(rawBytes);
    const sig = secp256k1.sign(msgHash, pk, { lowS: true });
    const sigBytes = new Uint8Array(65);
    sigBytes.set(hexToBytes(sig.toCompactHex()), 0);
    sigBytes[64] = sig.recovery ?? 0;
    const signature = bytesToHex(sigBytes);

    // Derive from address in base58
    const fromAddr = await hexToBase58Check(ownerHex);

    // Audit
    await admin.rpc("log_audit_event", {
      _user_id: uid,
      _event_type: "dryrun_tron_payout",
      _event_details: { amount, to_address: toAddress, txID: tx.txID },
    });

    return new Response(JSON.stringify({
      success: true,
      dry_run: true,
      txID: tx.txID,
      raw_data_hex: tx.raw_data_hex,
      signature,
      from: fromAddr,
      to: toAddress,
      amount_usdt: amount,
      amount_sun: amountUnits.toString(),
      message: "✅ Signing works! Transaction built and signed but NOT broadcast.",
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    const status = e.status ?? 500;
    return new Response(JSON.stringify({ error: e.message ?? "Internal error" }), {
      status, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

// ---- Utility functions ----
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
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let num = 0n;
  for (const b of full) num = num * 256n + BigInt(b);
  let out = "";
  while (num > 0n) { out = ALPHABET[Number(num % 58n)] + out; num = num / 58n; }
  for (const b of full) { if (b === 0) out = "1" + out; else break; }
  return out;
}
