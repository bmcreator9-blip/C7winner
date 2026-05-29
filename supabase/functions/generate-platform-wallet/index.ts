import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.2";
import { ethers } from "https://esm.sh/ethers@6.13.1";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Verify caller is authenticated
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Verify user with anon-level client
    const anonClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await anonClient.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Check admin role
    const { data: isAdmin } = await anonClient.rpc("has_role", {
      _user_id: user.id,
      _role: "admin",
    });
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "Forbidden: admin only" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Require valid admin PIN session (2FA)
    const adminClient0 = createClient(supabaseUrl, serviceKey);
    const pinToken = req.headers.get("x-admin-pin-session");
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!pinToken || !UUID_RE.test(pinToken)) {
      return new Response(JSON.stringify({ error: "Admin PIN session required" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: pinSession } = await adminClient0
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


    // Generate wallet
    const wallet = ethers.Wallet.createRandom();
    const address = wallet.address;
    const privateKey = wallet.privateKey;

    // Encrypt with a dedicated, high-entropy secret (NOT the service-role JWT, whose
    // first 32 chars are a constant JWT header prefix and provide no real entropy).
    const encryptionSecret = Deno.env.get("PLATFORM_WALLET_ENCRYPTION_KEY");
    if (!encryptionSecret || encryptionSecret.length < 32) {
      console.error("PLATFORM_WALLET_ENCRYPTION_KEY missing or too short");
      return new Response(JSON.stringify({ error: "Server misconfigured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const encoder = new TextEncoder();
    // Derive a 256-bit AES key by SHA-256 hashing the secret so any input length is supported safely.
    const rawKey = await crypto.subtle.digest("SHA-256", encoder.encode(encryptionSecret));
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      rawKey,
      { name: "AES-GCM" },
      false,
      ["encrypt"],
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      keyMaterial,
      encoder.encode(privateKey),
    );
    const encryptedHex =
      Array.from(iv).map((b) => b.toString(16).padStart(2, "0")).join("") +
      ":" +
      Array.from(new Uint8Array(encrypted)).map((b) => b.toString(16).padStart(2, "0")).join("");

    // Store using service role client (bypasses RLS)
    const adminClient = createClient(supabaseUrl, serviceKey);

    const { error: keyError } = await adminClient
      .from("platform_wallet_keys")
      .insert({ wallet_address: address, encrypted_private_key: encryptedHex });

    if (keyError) {
      console.error("Failed to store key:", keyError);
      return new Response(JSON.stringify({ error: "Failed to store wallet key" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Update admin_casino_config with public address
    const { error: configError } = await adminClient
      .from("admin_casino_config")
      .update({ platform_wallet_address: address, updated_by: user.id })
      .eq("id", "default");

    if (configError) {
      console.error("Failed to update config:", configError);
      return new Response(JSON.stringify({ error: "Failed to update platform config" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Return ONLY the public address
    return new Response(JSON.stringify({ address }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("generate-platform-wallet error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
