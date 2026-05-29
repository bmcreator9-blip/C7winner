import { userClient, corsHeaders, statusFromError, json } from "../_shared/rpc-helpers.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { amount, chain, to_address, idempotency_key } = await req.json();
    if (typeof amount !== "number" || !chain || !to_address || !idempotency_key) {
      return json({ error: "amount, chain, to_address, idempotency_key required" }, 400);
    }
    const supabase = userClient(req);
    const { data, error } = await supabase.rpc("rpc_request_withdrawal_v2", {
      p_amount: amount,
      p_chain: chain,
      p_to_address: to_address,
      p_idempotency_key: idempotency_key,
    });
    if (error) return json({ error: error.message }, statusFromError(error.message));
    return json(data);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "unknown" }, 500);
  }
});
