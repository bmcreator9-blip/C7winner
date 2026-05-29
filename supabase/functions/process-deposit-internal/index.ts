// Service-role only: called from webhook handlers (Razorpay/Stripe/CCAvenue/crypto monitor).
// Requires X-Internal-Auth header matching INTERNAL_DEPOSIT_TOKEN secret.
import { serviceClient, corsHeaders, statusFromError, json } from "../_shared/rpc-helpers.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const expected = Deno.env.get("INTERNAL_DEPOSIT_TOKEN");
    const provided = req.headers.get("x-internal-auth");
    if (!expected || provided !== expected) return json({ error: "forbidden" }, 403);

    const { user_id, amount, payment_id, provider, description } = await req.json();
    if (!user_id || typeof amount !== "number" || !payment_id || !provider) {
      return json({ error: "user_id, amount, payment_id, provider required" }, 400);
    }
    const supabase = serviceClient();
    const { data, error } = await supabase.rpc("rpc_process_deposit", {
      p_user_id: user_id,
      p_amount: amount,
      p_payment_id: payment_id,
      p_provider: provider,
      p_description: description ?? null,
    });
    if (error) return json({ error: error.message }, statusFromError(error.message));
    return json(data);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "unknown" }, 500);
  }
});
