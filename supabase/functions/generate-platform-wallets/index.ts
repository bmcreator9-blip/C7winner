// Auto-generates the EVM (ETH/BSC) platform hot wallet.
// Stores AES-GCM encrypted private key in platform_wallet_keys (chain='EVM').
// Returns ONLY the public address. Idempotent: skips if already provisioned
// unless { regenerate: true } is passed (admin only).
//
// NOTE: TRON generation is intentionally omitted here — the `tronweb` npm
// package is unreliable in the Deno edge runtime. The owner can add a TRON
// address manually later via System Config, or we can generate one with a
// pure-crypto approach in a follow-up.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { ethers } from "https://esm.sh/ethers@6.13.1";
import { secp256k1 } from "https://esm.sh/@noble/curves@1.4.0/secp256k1";
import { keccak_256 } from "https://esm.sh/@noble/hashes@1.4.0/sha3";
import { sha256 } from "https://esm.sh/@noble/hashes@1.4.0/sha256";

// Base58 encoding for TRON addresses
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Encode(bytes: Uint8Array): string {
  let num = 0n;
  for (const b of bytes) num = (num << 8n) + BigInt(b);
  let out = "";
  while (num > 0n) { out = B58[Number(num % 58n)] + out; num /= 58n; }
  for (const b of bytes) { if (b === 0) out = "1" + out; else break; }
  return out;
}

function generateTronWallet(): { address: string; privateKey: string } {
  const pk = secp256k1.utils.randomPrivateKey();
  const pub = secp256k1.getPublicKey(pk, false).slice(1); // drop 0x04 prefix
  const hash = keccak_256(pub);
  const addr21 = new Uint8Array(21);
  addr21[0] = 0x41;
  addr21.set(hash.slice(-20), 1);
  const checksum = sha256(sha256(addr21)).slice(0, 4);
  const full = new Uint8Array(25);
  full.set(addr21, 0);
  full.set(checksum, 21);
  return {
    address: base58Encode(full),
    privateKey: Array.from(pk).map((x) => x.toString(16).padStart(2, "0")).join(""),
  };
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function toHex(b: Uint8Array): string {
  return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function getOrCreateEncryptionKey(_admin: any): Promise<string> {
  const fromEnv = Deno.env.get("PLATFORM_WALLET_ENCRYPTION_KEY");
  if (fromEnv && fromEnv.length >= 32) return fromEnv;

  // Fail closed: no service-role-derived fallback. The encryption key MUST be
  // a dedicated project secret so that compromise of SUPABASE_SERVICE_ROLE_KEY
  // alone does not let an attacker decrypt stored hot-wallet private keys.
  throw new Error(
    "PLATFORM_WALLET_ENCRYPTION_KEY is not configured (must be at least 32 chars). " +
    "Set it as a dedicated project secret before generating or using platform wallets."
  );
}

async function encryptKey(plain: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const rawKey = await crypto.subtle.digest("SHA-256", enc.encode(secret));
  const key = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plain));
  return `${toHex(iv)}:${toHex(new Uint8Array(ct))}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const anon = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: { user } } = await anon.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: isAdmin } = await anon.rpc("has_role", { _user_id: user.id, _role: "admin" });
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "Admin only" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Require valid admin PIN session (2FA)
    const _adminPin = createClient(supabaseUrl, serviceKey);
    const pinToken = req.headers.get("x-admin-pin-session");
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!pinToken || !UUID_RE.test(pinToken)) {
      return new Response(JSON.stringify({ error: "Admin PIN session required" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: pinSession } = await _adminPin
      .from("admin_pin_sessions")
      .select("user_id, expires_at")
      .eq("token", pinToken)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (!pinSession || pinSession.user_id !== user.id) {
      return new Response(JSON.stringify({ error: "PIN session invalid" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }


    const body = await req.json().catch(() => ({}));
    const regenerate = body?.regenerate === true;

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

    const encSecret = await getOrCreateEncryptionKey(admin);

    // Existing keys
    const { data: existing, error: existingErr } = await admin
      .from("platform_wallet_keys")
      .select("chain, wallet_address");
    if (existingErr) {
      console.error("Read platform_wallet_keys failed:", existingErr);
      return new Response(JSON.stringify({ error: `DB read failed: ${existingErr.message}` }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const existingMap = new Map<string, string>(
      (existing ?? []).map((r: any) => [r.chain, r.wallet_address]),
    );

    const result: {
      success: true;
      evm_address: string;
      tron_address: string;
      generated: string[];
      tron_error?: string;
    } = {
      success: true,
      evm_address: existingMap.get("EVM") ?? "",
      tron_address: existingMap.get("TRON") ?? "",
      generated: [],
      tron_error:
        "TRON auto-generation is disabled. Add a TRON hot wallet address in System Config.",
    };

    // EVM (ETH + BSC share the same key/address)
    if (!existingMap.has("EVM") || regenerate) {
      try {
        const w = ethers.Wallet.createRandom();
        const enc = await encryptKey(w.privateKey, encSecret);
        const { error } = await admin
          .from("platform_wallet_keys")
          .upsert(
            { chain: "EVM", wallet_address: w.address, encrypted_private_key: enc },
            { onConflict: "chain" },
          );
        if (error) throw new Error(`Save EVM key: ${error.message}`);
        result.evm_address = w.address;
        result.generated.push("EVM");
      } catch (evmErr: any) {
        console.error("EVM generation failed:", evmErr?.stack || evmErr?.message || evmErr);
        return new Response(
          JSON.stringify({ error: `EVM generation failed: ${evmErr?.message || evmErr}` }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    }

    // TRON via pure-crypto secp256k1 + keccak + base58check
    if (!existingMap.has("TRON") || regenerate) {
      try {
        const t = generateTronWallet();
        const enc = await encryptKey(t.privateKey, encSecret);
        const { error } = await admin
          .from("platform_wallet_keys")
          .upsert(
            { chain: "TRON", wallet_address: t.address, encrypted_private_key: enc },
            { onConflict: "chain" },
          );
        if (error) throw new Error(`Save TRON key: ${error.message}`);
        result.tron_address = t.address;
        result.generated.push("TRON");
        delete result.tron_error;
      } catch (tronErr: any) {
        console.error("TRON generation failed:", tronErr?.stack || tronErr?.message || tronErr);
        result.tron_error = `TRON generation failed: ${tronErr?.message || tronErr}`;
      }
    } else {
      delete result.tron_error;
    }

    // Mirror public addresses on admin_casino_config
    const cfgPatch: any = { updated_by: user.id };
    if (result.evm_address) cfgPatch.platform_wallet_address = result.evm_address;
    if (result.tron_address) cfgPatch.platform_tron_address = result.tron_address;
    const { error: cfgErr } = await admin
      .from("admin_casino_config")
      .update(cfgPatch)
      .eq("id", "default");
    if (cfgErr) {
      console.error("Update admin_casino_config failed:", cfgErr);
    }

    // Sync addresses into platform_wallets so admin Treasury + user deposit can read them.
    // EVM key powers both ERC20 and BEP20 hot wallets; TRON key powers TRC20.
    const walletUpdates: Array<{ chain: string; address: string }> = [];
    if (result.evm_address) {
      walletUpdates.push({ chain: "ERC20", address: result.evm_address });
      walletUpdates.push({ chain: "BEP20", address: result.evm_address });
    }
    if (result.tron_address) {
      walletUpdates.push({ chain: "TRC20", address: result.tron_address });
    }
    for (const { chain, address } of walletUpdates) {
      const { error: pwErr } = await admin
        .from("platform_wallets")
        .update({ wallet_address: address, updated_at: new Date().toISOString() })
        .eq("wallet_type", "hot")
        .eq("chain", chain);
      if (pwErr) console.error(`Sync platform_wallets ${chain} failed:`, pwErr);
    }

    await admin.rpc("log_audit_event", {
      _user_id: user.id,
      _event_type: "platform_wallets_generated",
      _event_details: { generated: result.generated, regenerate, evm_address: result.evm_address, tron_address: result.tron_address },
    });

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("generate-platform-wallets fatal:", e?.stack || e?.message || e);
    return new Response(JSON.stringify({ error: e?.message || "Internal error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
