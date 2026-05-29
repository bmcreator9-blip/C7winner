import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    if (userError || !userData?.user?.id) throw new Error("Unauthorized: invalid token");
    const userId = userData.user.id;
    const { data: prof } = await supabase.from("profiles").select("account_status").eq("id", userId).single();
    if (prof && prof.account_status && prof.account_status !== "active") throw new Error("Account suspended");

    const { session_id, tile_index } = await req.json();

    if (!Number.isInteger(tile_index) || tile_index < 0 || tile_index >= 25) {
      throw new Error("Invalid tile_index");
    }

    const { data: session } = await supabase
      .from("game_sessions")
      .select("*")
      .eq("id", session_id)
      .eq("user_id", userId)
      .eq("status", "active")
      .single();

    if (!session) throw new Error("No active mines session");

    const minePositions: number[] = session.game_data.mine_positions;
    const revealed: number[] = session.game_data.revealed || [];

    if (revealed.includes(tile_index)) throw new Error("Already revealed");

    if (minePositions.includes(tile_index)) {
      await supabase
        .from("game_sessions")
        .update({
          status: "completed",
          multiplier: 0,
          payout: 0,
          profit: -session.bet_amount,
          game_data: { ...session.game_data, revealed: [...revealed, tile_index], hit_mine: true },
          completed_at: new Date().toISOString(),
        })
        .eq("id", session_id);

      return new Response(JSON.stringify({
        is_mine: true, mine_positions: minePositions,
        multiplier: 0, payout: 0,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const newRevealed = [...revealed, tile_index];
    const safeTiles = 25 - minePositions.length;

    let mult = 1;
    for (let i = 0; i < newRevealed.length; i++) {
      const remaining = 25 - i;
      const safeRemaining = 25 - minePositions.length - i;
      mult *= safeRemaining > 0 ? remaining / safeRemaining : 1;
    }
    mult = Math.floor(mult * 0.96 * 100) / 100;

    await supabase
      .from("game_sessions")
      .update({ game_data: { ...session.game_data, revealed: newRevealed } })
      .eq("id", session_id);

    if (newRevealed.length >= safeTiles) {
      const payout = session.bet_amount * mult;
      await supabase.from("game_sessions").update({
        status: "completed", multiplier: mult,
        payout, profit: payout - session.bet_amount,
        completed_at: new Date().toISOString(),
      }).eq("id", session_id);

      await supabase.rpc("update_casino_balance", {
        p_user_id: userId, p_amount: payout,
        p_type: "win", p_reference_id: session_id,
      });
    }

    return new Response(JSON.stringify({
      is_mine: false, revealed: newRevealed,
      multiplier: mult, potential_payout: session.bet_amount * mult,
      tiles_remaining: safeTiles - newRevealed.length,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    console.error("[mines-reveal] Error:", raw);
    const isAuth = /Unauthorized|Account suspended/i.test(raw);
    const isKnown = /^(Invalid tile_index|Already revealed|No active mines session)/i.test(raw);
    const status = isAuth ? 401 : 400;
    const safe = isAuth ? "Unauthorized" : (isKnown ? raw : "Reveal failed");
    return new Response(JSON.stringify({ success: false, error: safe }), {
      status, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
