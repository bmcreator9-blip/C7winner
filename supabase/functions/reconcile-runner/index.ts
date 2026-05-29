// Phase A: read-only reconciliation runner.
// Calls rpc_reconcile_wallets() (which writes ONLY to convergence_diffs + reconcile_runs),
// then surfaces CRITICAL/WARNING findings to Telegram with a per-rule cooldown.
import { createClient } from "npm:@supabase/supabase-js@2";
import { sendTelegramMessage } from "../_shared/telegram.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TELEGRAM_ADMIN_CHAT_ID = Deno.env.get("TELEGRAM_ADMIN_CHAT_ID");

const COOLDOWN_MIN = 60;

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
    const { data: runResult, error: runErr } = await sb.rpc("rpc_reconcile_wallets");
    if (runErr) throw runErr;

    const summary = runResult as { run_id: number; wallets: number; critical: number; warning: number; info: number };

    // Pull NEW critical + warning findings from this run
    const { data: findings, error: findErr } = await sb
      .from("convergence_diffs")
      .select("rule_name,severity,user_id,entity_ref,expected,actual,diff,details,detected_at")
      .eq("reconcile_run_id", summary.run_id)
      .in("severity", ["CRITICAL", "WARNING"])
      .order("severity", { ascending: true })
      .limit(50);
    if (findErr) throw findErr;

    let alertsSent = 0;
    if (findings && findings.length > 0 && TELEGRAM_ADMIN_CHAT_ID) {
      // group by rule, apply cooldown
      const byRule: Record<string, typeof findings> = {};
      for (const f of findings) (byRule[f.rule_name] ||= []).push(f);

      for (const [rule, rows] of Object.entries(byRule)) {
        // cooldown check via audit_logs marker
        const since = new Date(Date.now() - COOLDOWN_MIN * 60_000).toISOString();
        const { data: recent } = await sb
          .from("audit_logs")
          .select("id")
          .eq("event_type", "reconcile_alert")
          .eq("source", rule)
          .gte("created_at", since)
          .limit(1);
        if (recent && recent.length > 0) continue;

        const sample = rows.slice(0, 5).map((r) =>
          `• ${r.entity_ref ?? r.user_id ?? "—"} exp=${r.expected ?? "-"} act=${r.actual ?? "-"} diff=${r.diff ?? "-"}`
        ).join("\n");
        const text = `🚨 *${rule}* (${rows[0].severity})\nRun #${summary.run_id} — ${rows.length} finding(s)\n${sample}`;

        try {
          await sendTelegramMessage(TELEGRAM_ADMIN_CHAT_ID, text, { parse_mode: "Markdown" });
          alertsSent++;
          // marker (best-effort via audit_logs)
          await sb.from("audit_logs").insert({
            event_type: "reconcile_alert",
            source: rule,
            event_details: { run_id: summary.run_id, count: rows.length },
          } as never);
        } catch (_e) { /* swallow alert send errors */ }
      }
    }

    return new Response(JSON.stringify({ ok: true, ...summary, alerts_sent: alertsSent }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[reconcile-runner]", e);
    return new Response(JSON.stringify({ ok: false, error: String((e as Error).message) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
