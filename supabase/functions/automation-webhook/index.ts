import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface AutomationPayload {
  event_type: "user_signup" | "transaction" | "kyc_submission" | "p2p_trade";
  webhook_url: string;
  data: Record<string, unknown>;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Verify authentication
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const token = authHeader.replace("Bearer ", "");
    const authClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: claimsData, error: claimsError } = await authClient.auth.getUser(token);
    if (claimsError || !claimsData?.user) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const userId = claimsData?.user?.id;

    // Verify admin role
    const serviceClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const { data: isAdmin } = await serviceClient.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });

    if (!isAdmin) {
      return new Response(
        JSON.stringify({ error: "Admin access required" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { event_type, webhook_url, data }: AutomationPayload = await req.json();

    console.log(`Processing automation event: ${event_type}`);

    if (!webhook_url) {
      return new Response(
        JSON.stringify({ error: "Webhook URL is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // SSRF protection: HTTPS only + host allowlist + block private/loopback ranges
    const ALLOWED_HOSTS = [
      "hooks.zapier.com",
      "hook.us1.make.com",
      "hook.eu1.make.com",
      "hook.eu2.make.com",
      "hooks.slack.com",
      "n8n.io",
    ];
    const PRIVATE_HOST_RE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1|fc00:|fe80:)/i;

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(webhook_url);
    } catch {
      return new Response(
        JSON.stringify({ error: "Invalid webhook URL" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const host = parsedUrl.hostname.toLowerCase();
    const allowed =
      parsedUrl.protocol === "https:" &&
      !PRIVATE_HOST_RE.test(host) &&
      ALLOWED_HOSTS.some((h) => host === h || host.endsWith("." + h));

    if (!allowed) {
      return new Response(
        JSON.stringify({ error: "Webhook host is not on the allowlist or uses an insecure scheme" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Send webhook to external automation service (n8n, Zapier, etc.)
    const webhookResponse = await fetch(parsedUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        event_type,
        timestamp: new Date().toISOString(),
        data,
        source: "dreamcoin-platform",
      }),
    });

    // Log the automation event
    await serviceClient.from("audit_logs").insert({
      user_id: userId,
      event_type: `automation_${event_type}`,
      event_details: {
        webhook_url: webhook_url.substring(0, 50) + "...",
        status: webhookResponse.ok ? "success" : "failed",
        response_status: webhookResponse.status,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: `Automation triggered for ${event_type}`,
        webhook_status: webhookResponse.status,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: unknown) {
    console.error("Automation webhook error:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
