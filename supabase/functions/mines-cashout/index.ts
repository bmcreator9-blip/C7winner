import { userClient, serviceClient, corsHeaders, statusFromError, json } from "../_shared/rpc-helpers.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    // Explicit JWT signature verification (verify_jwt=false function invariant).
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Unauthorized" }, 401);
    const admin = serviceClient();
    const { data: u, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !u?.user?.id) return json({ error: "Unauthorized" }, 401);

    const { game_id } = await req.json();
    if (!game_id) return json({ error: "game_id required" }, 400);

    const supabase = userClient(req);
    const { data, error } = await supabase.rpc("rpc_mines_cashout", { p_game_id: game_id });
    if (error) {
      console.error("[mines-cashout] rpc error:", error.message);
      const isKnown = /^(GAME_NOT_ACTIVE|NOT_FOUND|UNAUTHORIZED|INVALID|MUST_)/i.test(error.message);
      return json({ error: isKnown ? error.message : "Cashout failed" }, statusFromError(error.message));
    }
    return json(data);
  } catch (e) {
    const raw = e instanceof Error ? e.message : "unknown";
    console.error("[mines-cashout] Error:", raw);
    return json({ error: "Cashout failed" }, 500);
  }
});
