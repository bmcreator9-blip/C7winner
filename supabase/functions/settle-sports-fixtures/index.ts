// Pull final scores from TheSportsDB for past scheduled fixtures and settle bets.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.95.0";
import { corsHeaders } from "https://esm.sh/@supabase/supabase-js@2.95.0/cors";

const SPORTSDB = "https://www.thesportsdb.com/api/v1/json/3";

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

  // Fixtures whose start_time has passed and still scheduled
  const { data: fixtures, error } = await sb
    .from("sports_fixtures")
    .select("id, external_id")
    .eq("status", "scheduled")
    .lt("start_time", new Date(Date.now() - 90 * 60_000).toISOString()) // started >90 min ago
    .limit(50);

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let settled = 0;
  const errors: string[] = [];

  for (const f of fixtures ?? []) {
    try {
      const tsdbId = (f.external_id as string).replace(/^tsdb-/, "");
      const r = await fetch(`${SPORTSDB}/lookupevent.php?id=${tsdbId}`);
      const j = await r.json();
      const ev = j?.events?.[0];
      if (!ev) continue;
      const home = ev.intHomeScore != null ? parseInt(ev.intHomeScore) : null;
      const away = ev.intAwayScore != null ? parseInt(ev.intAwayScore) : null;
      if (home == null || away == null || isNaN(home) || isNaN(away)) continue;

      const { error: rpcErr } = await sb.rpc("settle_sports_bets", {
        p_fixture_id: f.id,
        p_home_score: home,
        p_away_score: away,
      });
      if (rpcErr) errors.push(`${f.id}: ${rpcErr.message}`);
      else settled++;
    } catch (err) {
      errors.push(`${f.id}: ${(err as Error).message}`);
    }
  }

  return new Response(
    JSON.stringify({ ok: true, settled, errors }),
    { headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
