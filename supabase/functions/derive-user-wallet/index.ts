// Derive per-user HD deposit addresses (ETH, BSC, TRON, BTC).
// Pure-JS only — no WASM (incompatible with Supabase edge runtime).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { computeAddress, getBytes, hexlify } from "https://esm.sh/ethers@6.13.4";
import { HDKey } from "https://esm.sh/@scure/bip32@1.4.0";
import { mnemonicToSeedSync } from "https://esm.sh/@scure/bip39@1.3.0";
import * as secp from "https://esm.sh/@noble/secp256k1@2.1.0";
import { keccak_256 } from "https://esm.sh/@noble/hashes@1.4.0/sha3";
import { sha256 } from "https://esm.sh/@noble/hashes@1.4.0/sha256";
import { ripemd160 } from "https://esm.sh/@noble/hashes@1.4.0/ripemd160";
import { bech32 } from "https://esm.sh/@scure/base@1.1.6";
import bs58check from "https://esm.sh/bs58check@3.0.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function tronAddressFromCompressedPubkey(compressed: Uint8Array): string {
  // Decompress to 65 bytes (0x04 || X || Y)
  const point = secp.ProjectivePoint.fromHex(compressed);
  const uncompressed = point.toRawBytes(false); // 65 bytes
  const xy = uncompressed.slice(1);
  const hash = keccak_256(xy);
  const addr20 = hash.slice(-20);
  const raw = new Uint8Array(21);
  raw[0] = 0x41;
  raw.set(addr20, 1);
  return bs58check.encode(raw);
}

function btcP2WPKHAddress(compressedPubkey: Uint8Array): string {
  const hash160 = ripemd160(sha256(compressedPubkey));
  // bech32: hrp="bc", witver=0, program=hash160
  const words = [0, ...bech32.toWords(hash160)];
  return bech32.encode("bc", words, 90);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SEED = Deno.env.get("HD_WALLET_MASTER_SEED");
    if (!SEED) throw new Error("HD_WALLET_MASTER_SEED not configured");

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data: claims, error: claimsErr } = await admin.auth.getUser(authHeader.slice(7));
    if (claimsErr || !claims?.user?.id) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = claims?.user?.id as string;

    const { data: existing } = await admin
      .from("user_deposit_addresses")
      .select("chain,address,derivation_index")
      .eq("user_id", userId);

    const have = new Set((existing ?? []).map((r) => r.chain));
    const result: Record<string, string> = {};
    for (const r of existing ?? []) result[r.chain] = r.address;

    const chainsNeeded = ["ETH", "BSC", "TRON", "BTC"].filter((c) => !have.has(c));
    if (chainsNeeded.length === 0) {
      return new Response(JSON.stringify({ success: true, addresses: result }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let index: number;
    if (existing && existing.length > 0) {
      index = Number(existing[0].derivation_index);
    } else {
      const { data: seqRow } = await admin.rpc("nextval_user_wallet_index" as any);
      index = Number(seqRow);
    }

    const raw = SEED.trim();
    let seedBytes: Uint8Array;
    const hexClean = raw.replace(/^0x/i, "");
    if (/\s/.test(raw) && raw.split(/\s+/).length >= 12) {
      // BIP-39 mnemonic
      seedBytes = mnemonicToSeedSync(raw);
    } else if (/^[0-9a-fA-F]+$/.test(hexClean) && hexClean.length >= 64 && hexClean.length % 2 === 0) {
      const bytes = new Uint8Array(hexClean.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hexClean.substr(i * 2, 2), 16);
      seedBytes = bytes;
    } else {
      // Fallback: deterministic seed from arbitrary string via double SHA-256 (64 bytes)
      const h1 = sha256(new TextEncoder().encode("DTX-HD-SEED-v1:" + raw));
      const h2 = sha256(new TextEncoder().encode("DTX-HD-SEED-v2:" + raw));
      seedBytes = new Uint8Array(64);
      seedBytes.set(h1, 0);
      seedBytes.set(h2, 32);
    }
    const root = HDKey.fromMasterSeed(seedBytes);

    // ETH / BSC — m/44'/60'/0'/0/index
    const ethNode = root.derive(`m/44'/60'/0'/0/${index}`);
    if (!ethNode.privateKey) throw new Error("ETH derivation failed");
    const ethAddr = computeAddress(hexlify(ethNode.privateKey));

    // TRON — m/44'/195'/0'/0/index
    const tronNode = root.derive(`m/44'/195'/0'/0/${index}`);
    if (!tronNode.publicKey) throw new Error("TRON derivation failed");
    const tronAddr = tronAddressFromCompressedPubkey(tronNode.publicKey);

    // BTC — m/84'/0'/0'/0/index (native segwit)
    const btcNode = root.derive(`m/84'/0'/0'/0/${index}`);
    if (!btcNode.publicKey) throw new Error("BTC derivation failed");
    const btcAddr = btcP2WPKHAddress(btcNode.publicKey);

    const toInsert: Array<{ user_id: string; chain: string; address: string; derivation_index: number }> = [];
    if (!have.has("ETH"))  toInsert.push({ user_id: userId, chain: "ETH",  address: ethAddr,  derivation_index: index });
    if (!have.has("BSC"))  toInsert.push({ user_id: userId, chain: "BSC",  address: ethAddr,  derivation_index: index });
    if (!have.has("TRON")) toInsert.push({ user_id: userId, chain: "TRON", address: tronAddr, derivation_index: index });
    if (!have.has("BTC"))  toInsert.push({ user_id: userId, chain: "BTC",  address: btcAddr,  derivation_index: index });

    if (toInsert.length > 0) {
      const { error: insErr } = await admin.from("user_deposit_addresses").insert(toInsert);
      if (insErr) throw insErr;
      for (const r of toInsert) result[r.chain] = r.address;
    }

    return new Response(JSON.stringify({ success: true, addresses: result }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("derive-user-wallet error:", e instanceof Error ? (e.stack || e.message) : e);
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
