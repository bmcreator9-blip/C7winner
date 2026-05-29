// F4 anomaly watchdog. Runs every minute via pg_cron.
// Reads recent signals, trips circuit breakers, auto-quarantines drifting wallets,
// releases due payout holds, and sends Telegram alerts with per-rule cooldown.
import { createClient } from "npm:@supabase/supabase-js@2";
import { sendTelegramMessage } from "../_shared/telegram.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TELEGRAM_ADMIN_CHAT_ID = Deno.env.get("TELEGRAM_ADMIN_CHAT_ID");
const COOLDOWN_MIN = 15;

type Threshold = Record<string, number>;

async function alert(rule: string, severity: string, scope: string, summary: string, sb: any) {
  if (!TELEGRAM_ADMIN_CHAT_ID) return;
  if (severity !== "critical") {
    const since = new Date(Date.now() - COOLDOWN_MIN * 60_000).toISOString();
    const { data: recent } = await sb
      .from("audit_logs")
      .select("id")
      .eq("event_type", "watchdog_alert")
      .eq("source", rule)
      .gte("created_at", since)
      .limit(1);
    if (recent && recent.length > 0) return;
  }
  try {
    // Watchdog historically used Markdown formatting via the AI gateway proxy.
    // Direct Bot API accepts parse_mode in extras.
    await sendTelegramMessage(
      TELEGRAM_ADMIN_CHAT_ID,
      `🛡 *Watchdog:* ${rule}\nSeverity: *${severity}*\nScope: \`${scope}\`\n${summary}`,
      { parse_mode: "Markdown" },
    );
    await sb.from("audit_logs").insert({
      event_type: "watchdog_alert",
      source: rule,
      event_details: { severity, scope, summary },
    });
  } catch { /* swallow */ }
}

async function logEvent(sb: any, rule: string, severity: string, scope: string, evidence: any, action: string) {
  await sb.from("anomaly_events").insert({ rule, severity, scope, evidence, action_taken: action });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const cronSecret = Deno.env.get("CRON_SECRET");
  if (!bearer || (bearer !== cronSecret && bearer !== SERVICE_ROLE)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  try {
    // load thresholds
    const { data: thr } = await sb.from("containment_thresholds").select("key,value");
    const T: Threshold = Object.fromEntries((thr ?? []).map((r: any) => [r.key, Number(r.value)]));

    // 0. auto-reset elapsed breakers
    await sb.rpc("rpc_auto_reset_due_breakers");

    const fires: any[] = [];

    // 1. Critical convergence drift
    {
      const since = new Date(Date.now() - 5 * 60_000).toISOString();
      const { count } = await sb
        .from("convergence_diffs")
        .select("id", { count: "exact", head: true })
        .eq("severity", "CRITICAL")
        .gte("detected_at", since);
      const limit = T.convergence_critical_streak ?? 3;
      if ((count ?? 0) >= limit) {
        await sb.rpc("rpc_trip_breaker", {
          p_scope: "withdrawals", p_reason: `convergence: ${count} critical in 5m`,
          p_metadata: { count }, p_auto_reset_minutes: 30,
        });
        await sb.rpc("rpc_trip_breaker", {
          p_scope: "admin_credits", p_reason: `convergence: ${count} critical in 5m`,
          p_metadata: { count }, p_auto_reset_minutes: 30,
        });
        await sb.rpc("rpc_quarantine_sweep");
        await logEvent(sb, "convergence_critical_streak", "critical", "withdrawals", { count, limit }, "trip+quarantine_sweep");
        await alert("convergence_critical_streak", "critical", "withdrawals", `${count} critical drift rows in 5m (limit ${limit}). Quarantine sweep ran.`, sb);
        fires.push("convergence_critical_streak");
      }
    }

    // 2. Self-test failure streak
    {
      const { data } = await sb
        .from("dual_path_log")
        .select("status,created_at")
        .eq("route", "rpc_self_test")
        .order("created_at", { ascending: false })
        .limit(5);
      const limit = T.self_test_failure_streak ?? 2;
      let streak = 0;
      for (const r of (data ?? [])) {
        if (r.status !== "ok") streak++; else break;
      }
      if (streak >= limit) {
        await sb.rpc("rpc_trip_breaker", {
          p_scope: "bets", p_reason: `self-test failures: ${streak}`,
          p_metadata: { streak }, p_auto_reset_minutes: 15,
        });
        await logEvent(sb, "self_test_failure_streak", "critical", "bets", { streak }, "trip");
        await alert("self_test_failure_streak", "critical", "bets", `${streak} consecutive self-test failures.`, sb);
        fires.push("self_test_failure_streak");
      }
    }

    // 3. Withdrawal velocity
    {
      const since = new Date(Date.now() - 10 * 60_000).toISOString();
      const { data } = await sb
        .from("crypto_withdrawals")
        .select("amount")
        .in("status", ["pending", "approved", "processing"])
        .gte("created_at", since);
      const total = (data ?? []).reduce((s: number, r: any) => s + Number(r.amount ?? 0), 0);
      const limit = T.max_withdrawal_velocity_usd ?? 1000;
      if (total > limit) {
        await sb.rpc("rpc_trip_breaker", {
          p_scope: "withdrawals", p_reason: `velocity: $${total.toFixed(2)} in 10m`,
          p_metadata: { total, limit }, p_auto_reset_minutes: 20,
        });
        await logEvent(sb, "withdrawal_velocity", "critical", "withdrawals", { total, limit }, "trip");
        await alert("withdrawal_velocity", "critical", "withdrawals", `Withdrawals $${total.toFixed(2)} in 10m exceeds $${limit}.`, sb);
        fires.push("withdrawal_velocity");
      } else if (total > 0.8 * limit) {
        await logEvent(sb, "withdrawal_velocity", "warn", "withdrawals", { total, limit }, "warn_only");
        await alert("withdrawal_velocity", "warn", "withdrawals", `Withdrawals $${total.toFixed(2)} approaching limit $${limit}.`, sb);
      }
    }

    // 4. Treasury depletion (hot wallets)
    {
      const minHot = T.min_hot_wallet_usd ?? 25;
      const { data: hot } = await sb
        .from("platform_wallets")
        .select("chain,onchain_balance,balance,wallet_type")
        .eq("wallet_type", "hot");
      const lows = (hot ?? []).filter((w: any) => Number(w.onchain_balance ?? w.balance ?? 0) < minHot);
      if (lows.length > 0) {
        await sb.rpc("rpc_trip_breaker", {
          p_scope: "withdrawals", p_reason: `hot wallet < $${minHot}`,
          p_metadata: { lows }, p_auto_reset_minutes: null,
        });
        await logEvent(sb, "treasury_depletion", "critical", "withdrawals", { lows, minHot }, "trip");
        await alert("treasury_depletion", "critical", "withdrawals", `Hot wallet below $${minHot}. Withdrawals paused.`, sb);
        fires.push("treasury_depletion");
      }
    }

    // 5. Hold queue auto-release
    const { data: releaseRes } = await sb.rpc("rpc_release_due_holds");

    return new Response(JSON.stringify({ ok: true, fires, release: releaseRes }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[anomaly-watchdog]", e);
    return new Response(JSON.stringify({ ok: false, error: String((e as Error).message) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
