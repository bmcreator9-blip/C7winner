// AI Coach — D-ID realistic talking-avatar bridge.
// Reads the D-ID API key from admin_casino_config (admin-only column) using the
// service role, generates a "talk" via D-ID, and returns the resulting video URL.
// The key is NEVER returned to the client.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface TalkBody {
  text?: string;
  test?: boolean;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Auth: require a logged-in user.
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    if (!jwt) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Per-user rate limit: 10 talks per hour
    const { data: rateOk, error: rateErr } = await supabase.rpc("check_rate_limit", {
      _user_id: userData.user.id,
      _action_type: "ai_coach_talk",
      _max_attempts: 10,
      _window_minutes: 60,
    });
    if (rateErr || rateOk === false) {
      return new Response(
        JSON.stringify({ error: "Rate limit exceeded. Try again later." }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const body = (await req.json().catch(() => ({}))) as TalkBody;
    const text = (body.text ?? "").toString().trim().slice(0, 600);
    if (!text) {
      return new Response(JSON.stringify({ error: "text is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Pull non-secret config (service role bypasses RLS — safe because we only read a single row).
    const { data: cfg, error: cfgErr } = await supabase
      .from("admin_casino_config")
      .select("did_presenter_id, did_voice_id, ai_coach_enabled")
      .eq("id", "default")
      .single();
    if (cfgErr) throw cfgErr;

    // The D-ID API key now lives only as a backend secret, never in the database.
    const didKey = Deno.env.get("DID_API_KEY") ?? "";
    if (!didKey) {
      return new Response(JSON.stringify({ error: "AI avatar not configured. Set the DID_API_KEY backend secret." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // The `test` flag may only bypass the admin enable toggle for verified admins.
    let isAdmin = false;
    if (body.test) {
      const { data: adminCheck } = await supabase.rpc("has_role", {
        _user_id: userData.user.id,
        _role: "admin",
      });
      isAdmin = adminCheck === true;
    }
    if (!cfg.ai_coach_enabled && !isAdmin) {
      return new Response(JSON.stringify({ error: "AI coach is disabled" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // D-ID accepts either "Basic <base64>" or a raw API key. Pass through.
    const auth = didKey.startsWith("Basic ") ? didKey : `Basic ${didKey}`;

    const didRes = await fetch("https://api.d-id.com/talks", {
      method: "POST",
      headers: {
        Authorization: auth,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        presenter_id: cfg.did_presenter_id || "amy-Aq6OmGZnMt",
        script: {
          type: "text",
          input: text,
          provider: {
            type: "microsoft",
            voice_id: cfg.did_voice_id || "en-US-JennyNeural",
          },
        },
        config: { stitch: true },
      }),
    });

    const didJson = await didRes.json().catch(() => ({}));
    if (!didRes.ok) {
      return new Response(
        JSON.stringify({ error: `D-ID error [${didRes.status}]: ${didJson?.description || didJson?.message || "request failed"}` }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    return new Response(JSON.stringify({ id: didJson.id, status: didJson.status ?? "created" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "ai-coach-talk failed";
    console.error("ai-coach-talk error:", e);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
