import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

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

    const serviceClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    // Verify admin role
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

    // Require admin PIN session (2FA)
    const pinToken = req.headers.get("x-admin-pin-session");
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!pinToken || !UUID_RE.test(pinToken)) {
      return new Response(JSON.stringify({ error: "Admin PIN session required" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: pinSession } = await serviceClient
      .from("admin_pin_sessions")
      .select("user_id, expires_at")
      .eq("token", pinToken)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (!pinSession || pinSession.user_id !== userId) {
      return new Response(JSON.stringify({ error: "PIN session invalid" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }


    const { task_type } = await req.json();

    // Validate task_type
    const validTasks = ["process_pending_transactions", "check_kyc_status", "update_staking_rewards", "cleanup_expired_p2p_ads"];
    if (!validTasks.includes(task_type)) {
      return new Response(
        JSON.stringify({ error: `Unknown task type: ${task_type}` }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log(`Running scheduled task: ${task_type}`);

    let result: Record<string, unknown> = {};

    switch (task_type) {
      case "process_pending_transactions": {
        const { data: pendingTx, error: txError } = await serviceClient
          .from("transactions")
          .select("*")
          .eq("status", "pending")
          .lt("created_at", new Date(Date.now() - 3600000).toISOString());

        if (txError) throw txError;
        result = { processed_transactions: pendingTx?.length || 0 };
        break;
      }

      case "check_kyc_status": {
        const { data: pendingKyc, error: kycError } = await serviceClient
          .from("kyc_submissions")
          .select("*")
          .eq("status", "pending")
          .lt("submitted_at", new Date(Date.now() - 86400000).toISOString());

        if (kycError) throw kycError;
        result = { pending_kyc_count: pendingKyc?.length || 0 };
        break;
      }

      case "update_staking_rewards": {
        const { data: activeStakes, error: stakesError } = await serviceClient
          .from("stakes")
          .select("*")
          .eq("status", "active");

        if (stakesError) throw stakesError;

        let updatedCount = 0;
        for (const stake of activeStakes || []) {
          const dailyReward = (stake.amount * stake.reward_rate) / 365 / 100;
          const newTotalRewards = (stake.total_rewards || 0) + dailyReward;

          await serviceClient
            .from("stakes")
            .update({ total_rewards: newTotalRewards })
            .eq("id", stake.id);

          updatedCount++;
        }

        result = { updated_stakes: updatedCount };
        break;
      }

      case "cleanup_expired_p2p_ads": {
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600000).toISOString();
        const { data: expiredAds, error: adsError } = await serviceClient
          .from("p2p_ads")
          .update({ status: "expired" })
          .eq("status", "active")
          .lt("created_at", thirtyDaysAgo)
          .select();

        if (adsError) throw adsError;
        result = { expired_ads: expiredAds?.length || 0 };
        break;
      }
    }

    // Log the scheduled task execution
    await serviceClient.from("audit_logs").insert({
      user_id: userId,
      event_type: `scheduled_task_${task_type}`,
      event_details: result,
    });

    return new Response(
      JSON.stringify({
        success: true,
        task_type,
        result,
        executed_at: new Date().toISOString(),
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: unknown) {
    console.error("Scheduled task error:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
