// Public endpoint that returns PayPal client_id for frontend SDK loading.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const clientId = Deno.env.get("PAYPAL_CLIENT_ID") ?? "";
  const mode = (Deno.env.get("PAYPAL_MODE") ?? "production").toLowerCase();
  const env = mode === "sandbox" ? "sandbox" : "live";
  return new Response(
    JSON.stringify({ clientId, env }),
    { headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
