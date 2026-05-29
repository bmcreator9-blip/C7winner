import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MINUTES = 15;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // 1. Verify JWT & get user
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // User-scoped client for role check
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const token = authHeader.replace("Bearer ", "");
    const { data: claimsData, error: claimsError } = await userClient.auth.getUser(token);
    if (claimsError || !claimsData?.user?.id) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = claimsData?.user?.id as string;

    // Service role client for privileged operations
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // 2. Verify user has admin role
    const { data: isAdmin } = await userClient.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 3. Check rate limit
    const windowStart = new Date(
      Date.now() - RATE_LIMIT_WINDOW_MINUTES * 60 * 1000
    ).toISOString();

    const { data: recentAttempts } = await adminClient
      .from("admin_login_attempts")
      .select("id")
      .eq("user_id", userId)
      .eq("success", false)
      .gte("attempted_at", windowStart);

    const failedCount = recentAttempts?.length ?? 0;
    if (failedCount >= RATE_LIMIT_MAX) {
      return new Response(
        JSON.stringify({
          error: "Too many attempts. Please wait 15 minutes.",
          locked: true,
          remaining_attempts: 0,
        }),
        {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 4. Parse & validate input
    const body = await req.json();
    const pin = body?.pin;
    if (!pin || typeof pin !== "string" || pin.length < 1 || pin.length > 100) {
      return new Response(JSON.stringify({ error: "Invalid PIN" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 5. Get stored hash from secure credentials table
    const { data: creds } = await adminClient
      .from("admin_pin_credentials")
      .select("pin_hash")
      .eq("id", "default")
      .single();

    if (!creds?.pin_hash) {
      return new Response(
        JSON.stringify({ error: "Admin PIN not configured" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 6. Verify PIN using bcrypt (bcryptjs works in Deno edge runtime)
    const bcrypt = (await import("npm:bcryptjs@2.4.3")).default;
    const match = await bcrypt.compare(pin, creds.pin_hash);

    // 7. Log attempt
    await adminClient.from("admin_login_attempts").insert({
      user_id: userId,
      success: match,
      ip_address: req.headers.get("x-forwarded-for") || "unknown",
    });

    if (!match) {
      const remaining = RATE_LIMIT_MAX - failedCount - 1;
      return new Response(
        JSON.stringify({
          error: "Invalid PIN",
          remaining_attempts: Math.max(remaining, 0),
        }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 8. Success — persist a session token in admin_pin_sessions
    const { data: sessionRow, error: sessionErr } = await adminClient
      .from("admin_pin_sessions")
      .insert({ user_id: userId })
      .select("token")
      .single();

    if (sessionErr || !sessionRow?.token) {
      console.error("Failed to create admin pin session:", sessionErr);
      return new Response(
        JSON.stringify({ error: "Failed to create session" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ success: true, session_token: sessionRow.token }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (err) {
    console.error("verify-admin-pin error:", err);
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
