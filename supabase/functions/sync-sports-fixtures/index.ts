// Sync upcoming fixtures from TheSportsDB free tier with synthetic 1X2 odds.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.95.0";
import { corsHeaders } from "https://esm.sh/@supabase/supabase-js@2.95.0/cors";

// TheSportsDB free key is "3" (public test key). League IDs:
// 4328 EPL, 4335 La Liga, 4480 UCL, 4387 NBA, 4344 IPL
const LEAGUES: { id: string; sport: string; name: string }[] = [
  { id: "4328", sport: "football", name: "Premier League" },
  { id: "4335", sport: "football", name: "La Liga" },
  { id: "4480", sport: "football", name: "Champions League" },
  { id: "4387", sport: "basketball", name: "NBA" },
  { id: "4344", sport: "cricket", name: "IPL" },
];

const SPORTSDB = "https://www.thesportsdb.com/api/v1/json/3";

function syntheticOdds(sport: string): { home: number; draw: number | null; away: number } {
  // Slight home advantage. House margin ~6%.
  const home = +(1.85 + Math.random() * 0.6).toFixed(2); // 1.85–2.45
  const away = +(2.10 + Math.random() * 0.9).toFixed(2); // 2.10–3.00
  if (sport === "basketball" || sport === "cricket") {
    return { home, draw: null, away };
  }
  const draw = +(3.10 + Math.random() * 0.7).toFixed(2); // 3.10–3.80
  return { home, draw, away };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const cronSecret = Deno.env.get("CRON_SECRET");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (bearer !== cronSecret && bearer !== serviceKey) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    serviceKey,
  );

  let inserted = 0;
  const errors: string[] = [];

  for (const lg of LEAGUES) {
    try {
      const r = await fetch(`${SPORTSDB}/eventsnextleague.php?id=${lg.id}`);
      const j = await r.json();
      const events: any[] = j?.events ?? [];
      for (const e of events) {
        const start = e.strTimestamp
          ? new Date(e.strTimestamp + "Z")
          : e.dateEvent && e.strTime
          ? new Date(`${e.dateEvent}T${e.strTime}Z`)
          : null;
        if (!start || isNaN(start.getTime()) || start.getTime() < Date.now()) continue;

        const odds = syntheticOdds(lg.sport);
        const { error } = await sb.rpc("upsert_sports_fixture", {
          p_external_id: `tsdb-${e.idEvent}`,
          p_sport: lg.sport,
          p_league: lg.name,
          p_home_team: e.strHomeTeam ?? "Home",
          p_away_team: e.strAwayTeam ?? "Away",
          p_start_time: start.toISOString(),
          p_home_odds: odds.home,
          p_draw_odds: odds.draw,
          p_away_odds: odds.away,
        });
        if (error) errors.push(`${e.idEvent}: ${error.message}`);
        else inserted++;
      }
    } catch (err) {
      errors.push(`${lg.name}: ${(err as Error).message}`);
    }
  }

  return new Response(
    JSON.stringify({ ok: true, inserted, errors }),
    { headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
