// Returns a short-lived PayPal client token + clientId/env for the SDK.
// Required to load PayPal Hosted Fields (Advanced Card Processing).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const PAYPAL_BASE = (Deno.env.get("PAYPAL_MODE") ?? "production").toLowerCase() === "sandbox"
  ? "https://api-m.sandbox.paypal.com"
  : "https://api-m.paypal.com";

async function getAccessToken() {
  const id = Deno.env.get("PAYPAL_CLIENT_ID")!;
  const secret = Deno.env.get("PAYPAL_SECRET")!;
  const auth = btoa(`${id}:${secret}`);
  const r = await fetch(`${PAYPAL_BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!r.ok) throw new Error(`PayPal token failed: ${await r.text()}`);
  return (await r.json()).access_token as string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    // Optional auth: tie token to a logged-in customer when present, but allow anonymous loads too.
    const authHeader = req.headers.get("Authorization");
    let customerId: string | undefined;
    if (authHeader?.startsWith("Bearer ")) {
      try {
        const userClient = createClient(
          Deno.env.get("SUPABASE_URL")!,
          Deno.env.get("SUPABASE_ANON_KEY")!,
          { global: { headers: { Authorization: authHeader } } },
        );
        const { data } = await userClient.auth.getUser(authHeader.replace("Bearer ", ""));
        customerId = data?.user?.id;
      } catch { /* ignore */ }
    }

    const clientId = Deno.env.get("PAYPAL_CLIENT_ID") ?? "";
    const env = (Deno.env.get("PAYPAL_MODE") ?? "production").toLowerCase() === "sandbox" ? "sandbox" : "live";
    if (!clientId || !Deno.env.get("PAYPAL_SECRET")) {
      return new Response(JSON.stringify({ clientId, env, clientToken: null, error: "PayPal not configured" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const accessToken = await getAccessToken();
    const r = await fetch(`${PAYPAL_BASE}/v1/identity/generate-token`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "Accept-Language": "en_US",
      },
      body: JSON.stringify(customerId ? { customer_id: customerId } : {}),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      // Surface failure but still return clientId so legacy buttons can load
      return new Response(JSON.stringify({ clientId, env, clientToken: null, error: j?.error_description || j?.message || `HTTP ${r.status}` }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ clientId, env, clientToken: j.client_token }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
