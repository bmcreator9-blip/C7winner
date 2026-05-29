import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SYMBOL_TO_COINGECKO: Record<string, string> = {
  BTCUSD: "bitcoin",
  ETHUSD: "ethereum",
  BNBUSD: "binancecoin",
  SOLUSD: "solana",
  XRPUSD: "ripple",
  ADAUSD: "cardano",
  DOGEUSD: "dogecoin",
  TRXUSD: "tron",
};

async function fetchPrices(symbols: string[]): Promise<Record<string, number>> {
  const ids = symbols.map((s) => SYMBOL_TO_COINGECKO[s]).filter(Boolean).join(",");
  if (!ids) return {};
  const r = await fetch(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd`,
    { headers: { Accept: "application/json" } },
  );
  if (!r.ok) throw new Error(`oracle ${r.status}`);
  const data = await r.json();
  const out: Record<string, number> = {};
  for (const sym of symbols) {
    const id = SYMBOL_TO_COINGECKO[sym];
    if (id && data[id]?.usd) out[sym] = Number(data[id].usd);
  }
  return out;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Auth guard: only allow CRON_SECRET or service-role calls
  const cronSecret = Deno.env.get("CRON_SECRET");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const bearer = req.headers.get("authorization")?.replace(/^bearer\s+/i, "") ?? "";
  if (!bearer || (bearer !== cronSecret && bearer !== serviceKey)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supa = createClient(
      Deno.env.get("SUPABASE_URL")!,
      serviceKey,
    );

    const { data: positions, error } = await supa
      .from("trading_positions")
      .select("*")
      .eq("status", "open");
    if (error) throw error;

    if (!positions?.length) {
      return new Response(JSON.stringify({ ok: true, checked: 0, settled: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const symbols = Array.from(new Set(positions.map((p: any) => p.symbol)));
    const prices = await fetchPrices(symbols);
    let settled = 0;

    for (const p of positions) {
      const cur = prices[p.symbol];
      if (!cur) continue;

      let trigger: "tp" | "sl" | "liq" | null = null;
      let exitPrice = cur;

      if (p.position_type === "long") {
        if (cur <= Number(p.liquidation_price)) { trigger = "liq"; exitPrice = Number(p.liquidation_price); }
        else if (p.stop_loss && cur <= Number(p.stop_loss)) { trigger = "sl"; exitPrice = Number(p.stop_loss); }
        else if (p.take_profit && cur >= Number(p.take_profit)) { trigger = "tp"; exitPrice = Number(p.take_profit); }
      } else {
        if (cur >= Number(p.liquidation_price)) { trigger = "liq"; exitPrice = Number(p.liquidation_price); }
        else if (p.stop_loss && cur >= Number(p.stop_loss)) { trigger = "sl"; exitPrice = Number(p.stop_loss); }
        else if (p.take_profit && cur <= Number(p.take_profit)) { trigger = "tp"; exitPrice = Number(p.take_profit); }
      }

      if (!trigger) continue;

      // Compute pnl & settlement
      const pnl = p.position_type === "long"
        ? (exitPrice - Number(p.entry_price)) * Number(p.size)
        : (Number(p.entry_price) - exitPrice) * Number(p.size);
      const settle = trigger === "liq" ? 0 : Math.max(0, Number(p.margin) + pnl);
      const status = trigger === "liq" ? "liquidated" : "closed";
      const finalPnl = trigger === "liq" ? -Number(p.margin) : pnl;

      const { error: upErr } = await supa.from("trading_positions").update({
        status,
        closed_at: new Date().toISOString(),
        closed_price: exitPrice,
        realized_pnl: finalPnl,
        updated_at: new Date().toISOString(),
      }).eq("id", p.id).eq("status", "open");

      if (upErr) { console.error("update fail", p.id, upErr.message); continue; }

      if (settle > 0) {
        await supa.rpc("update_casino_balance", {
          p_user_id: p.user_id,
          p_amount: settle,
          p_type: finalPnl >= 0 ? "trade_win" : "trade_loss",
          p_reference_id: p.id,
          p_description: `${trigger.toUpperCase()} ${p.symbol} @ ${exitPrice}`,
        });
      }
      settled++;
    }

    return new Response(JSON.stringify({ ok: true, checked: positions.length, settled }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("settle-trading error", e);
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
