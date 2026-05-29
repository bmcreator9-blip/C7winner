import { userClient, corsHeaders, statusFromError, json } from "../_shared/rpc-helpers.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { bet_amount, mines_count, client_seed, idempotency_key } = await req.json();
    if (typeof bet_amount !== "number" || typeof mines_count !== "number" || !idempotency_key) {
      return json({ error: "bet_amount, mines_count, idempotency_key required" }, 400);
    }
    const supabase = userClient(req);
    const { data, error } = await supabase.rpc("rpc_place_mines_bet", {
      p_bet_amount: bet_amount,
      p_mines_count: mines_count,
      p_client_seed: client_seed ?? null,
      p_idempotency_key: idempotency_key,
    });
    if (error) return json({ error: error.message }, statusFromError(error.message));
    return json(data);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "unknown" }, 500);
  }
});
