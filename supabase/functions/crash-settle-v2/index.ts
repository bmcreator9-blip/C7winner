// Crash settle V2 — credits payout for a crash bet placed via place-bet-v2.
// Called by the client on manual cashout OR auto-cashout trigger.
// Validates against the authoritative crash_point stored on game_sessions.
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, idempotency-key, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const auth = req.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) throw new Error("Unauthorized");
    const { data: ud } = await supabase.auth.getUser(auth.replace("Bearer ", ""));
    const userId = ud?.user?.id;
    if (!userId) throw new Error("Unauthorized");

    const body = await req.json();
    const sessionId = String(body.session_id || "");
    const cashoutMult = Number(body.cashout_mult);
    if (!sessionId) throw new Error("session_id required");
    if (!Number.isFinite(cashoutMult) || cashoutMult <= 1) throw new Error("Invalid cashout_mult");

    const { data: session, error: sErr } = await supabase
      .from("game_sessions").select("*").eq("id", sessionId).maybeSingle();
    if (sErr || !session) throw new Error("Session not found");
    if (session.user_id !== userId) throw new Error("Unauthorized");
    if (session.game_type !== "crash") throw new Error("Not a crash session");

    const crashPoint = Number((session.game_data as any)?.crash_point ?? 0);
    if (!crashPoint) throw new Error("Invalid session");

    // Already settled? Return existing result (idempotent).
    if (Number(session.payout) > 0 || (session.game_data as any)?.settled_at) {
      const { data: w } = await supabase.from("casino_wallets")
        .select("balance").eq("user_id", userId).eq("currency", "USDT").maybeSingle();
      return new Response(JSON.stringify({
        success: true, already_settled: true,
        multiplier: Number(session.multiplier),
        payout: Number(session.payout),
        new_balance: Number(w?.balance ?? 0),
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" }});
    }

    // Clamp cashout to crash point. If cashout >= crash, it's a loss.
    const isWin = cashoutMult < crashPoint;
    const effectiveMult = isWin ? cashoutMult : 0;
    const bet = Number(session.bet_amount);
    const payout = isWin ? Number((bet * effectiveMult).toFixed(8)) : 0;

    let newBalance: number | null = null;
    if (payout > 0) {
      const { data: nb } = await supabase.rpc("apply_ledger_entry", {
        p_user_id: userId,
        p_amount: payout,
        p_type: "win",
        p_reference_id: session.id,
        p_idempotency_key: `${session.id}:cashout`,
        p_description: `crash win @ ${effectiveMult}x`,
        p_game_type: "crash",
      });
      newBalance = Number(nb);
    } else {
      const { data: w } = await supabase.from("casino_wallets")
        .select("balance").eq("user_id", userId).eq("currency", "USDT").maybeSingle();
      newBalance = Number(w?.balance ?? 0);
    }

    // Mark settled (best-effort — ledger is authoritative)
    await supabase.from("game_sessions").update({
      multiplier: effectiveMult,
      payout,
      profit: payout - bet,
      game_data: { ...(session.game_data as any), cashout_at: cashoutMult, settled_at: new Date().toISOString() },
    }).eq("id", session.id);

    return new Response(JSON.stringify({
      success: true, is_win: isWin, multiplier: effectiveMult, payout,
      crash_point: crashPoint, new_balance: newBalance,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" }});

  } catch (e: any) {
    const msg = String(e?.message || "Unknown error");
    const status = /Unauthorized/i.test(msg) ? 401
                 : /required|Invalid|not found|Not a/i.test(msg) ? 400 : 500;
    return new Response(JSON.stringify({ success: false, error: msg }),
      { status, headers: { ...corsHeaders, "Content-Type": "application/json" }});
  }
});
