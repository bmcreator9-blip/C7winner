import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createHmac } from "https://deno.land/std@0.177.0/node/crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // SECURITY: Always derive userId from verified JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) throw new Error("Unauthorized: missing auth token");
    const token = authHeader.replace("Bearer ", "");
    // Verify JWT signature via Supabase Auth — getClaims() decodes locally and can be forged.
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData?.user) throw new Error("Unauthorized: invalid token");
    const userId = userData.user.id;

    const body = await req.json().catch(() => ({}));
    let newClientSeed: string = typeof body.client_seed === "string" && body.client_seed.length > 0
      ? body.client_seed
      : "default";
    // Validate: max 256 chars, printable ASCII only
    if (newClientSeed.length > 256) {
      throw new Error("client_seed must be 256 characters or fewer");
    }
    if (!/^[\x20-\x7E]+$/.test(newClientSeed)) {
      throw new Error("client_seed must contain only printable ASCII characters");
    }

    // Rate limit seed rotations: 10 per hour per user
    const { data: rlOk } = await supabase.rpc("check_rate_limit", {
      _user_id: userId,
      _action_type: "rotate_seed",
      _max_attempts: 10,
      _window_minutes: 60,
    });
    if (rlOk === false) {
      return new Response(
        JSON.stringify({ success: false, error: "Too many seed rotations. Please try again later." }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Reveal old seed
    const { data: oldSeed } = await supabase
      .from("fair_seeds")
      .select("*")
      .eq("user_id", userId)
      .eq("is_active", true)
      .single();

    let revealedSeed = null;
    if (oldSeed) {
      await supabase
        .from("fair_seeds")
        .update({ is_active: false, revealed_at: new Date().toISOString() })
        .eq("id", oldSeed.id);
      revealedSeed = {
        server_seed: oldSeed.server_seed,
        server_seed_hash: oldSeed.server_seed_hash,
        client_seed: oldSeed.client_seed,
        nonce: oldSeed.nonce,
      };
    }

    // Create new seed
    const serverSeed = crypto.randomUUID() + crypto.randomUUID();
    const hash = createHmac("sha256", serverSeed).digest("hex");

    const { data: newSeed } = await supabase
      .from("fair_seeds")
      .insert({
        user_id: userId,
        server_seed: serverSeed,
        server_seed_hash: hash,
        client_seed: newClientSeed,
        nonce: 0,
      })
      .select("id, server_seed_hash, client_seed, nonce")
      .single();

    return new Response(JSON.stringify({
      success: true,
      revealed_seed: revealedSeed,
      new_seed: newSeed,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    const status = error.message?.includes("Unauthorized") ? 401 : 400;
    return new Response(JSON.stringify({ success: false, error: error.message }), {
      status, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
