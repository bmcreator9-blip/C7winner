import { userClient, corsHeaders, statusFromError, json } from "../_shared/rpc-helpers.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { game_id, tile } = await req.json();
    if (!game_id || typeof tile !== "number") {
      return json({ error: "game_id and tile required" }, 400);
    }
    const supabase = userClient(req);
    const { data, error } = await supabase.rpc("rpc_mines_reveal_v2", {
      p_game_id: game_id,
      p_tile: tile,
    });
    if (error) return json({ error: error.message }, statusFromError(error.message));
    return json(data);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "unknown" }, 500);
  }
});
