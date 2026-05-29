// Platform Health Agent — single endpoint that runs all checks server-side.
// Admin-only. Returns a structured report of every subsystem.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { telegramApi } from "../_shared/telegram.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const EDGE_FUNCTIONS = [
  "admin-casino", "ai-coach-talk", "automation-webhook", "capture-paypal-order",
  "casino-transfer", "casino-withdraw", "ccavenue-response", "check-tpsl",
  "create-ccavenue-order", "create-checkout", "create-fiat-topup",
  "create-paypal-order", "cron-scan-deposits", "derive-user-wallet",
  "generate-platform-wallet", "generate-platform-wallets",
  "get-paypal-config", "handle-email-suppression", "handle-email-unsubscribe",
  "mines-cashout", "mines-reveal", "notify-admins", "notify-event",
  "payments-webhook", "place-bet", "preview-transactional-email",
  "process-deposit", "process-email-queue", "process-swap", "process-withdrawal",
  "rotate-seed", "scan-user-deposits", "scheduled-tasks", "send-otp-email",
  "send-telegram-broadcast", "send-transactional-email",
  "settle-sports-fixtures", "settle-trading", "sync-sports-fixtures",
  "telegram-webhook", "verify-admin-pin", "verify-fiat-topup",
  "verify-otp-email", "verify-two-factor-pin",
];

type Status = "ok" | "warn" | "down";
interface Check {
  group: string;
  name: string;
  status: Status;
  latency_ms: number;
  detail: string;
}

async function timed<T>(fn: () => Promise<T>): Promise<{ value?: T; err?: string; ms: number }> {
  const t0 = Date.now();
  try {
    const value = await fn();
    return { value, ms: Date.now() - t0 };
  } catch (e) {
    return { err: String((e as Error).message ?? e), ms: Date.now() - t0 };
  }
}

async function pingFunction(name: string): Promise<Check> {
  const t0 = Date.now();
  try {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: "OPTIONS",
      signal: ctrl.signal,
      headers: {
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
        "Origin": SUPABASE_URL,
      },
    });
    clearTimeout(to);
    const ms = Date.now() - t0;
    const ok = res.status >= 200 && res.status < 500; // OPTIONS may return 204/200/404
    const status: Status = res.status >= 200 && res.status < 400 ? "ok" : res.status < 500 ? "warn" : "down";
    return { group: "Edge Functions", name, status: ok ? status : "down", latency_ms: ms, detail: `HTTP ${res.status}` };
  } catch (e) {
    return { group: "Edge Functions", name, status: "down", latency_ms: Date.now() - t0, detail: String((e as Error).message ?? e) };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // Auth: require admin
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  const userClient = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  const { data: claims, error: authErr } = await userClient.auth.getUser(authHeader.replace("Bearer ", ""));
  if (authErr || !claims?.user?.id) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  const admin = createClient(SUPABASE_URL, SERVICE_KEY);
  const { data: isAdmin } = await admin.rpc("has_role", { _user_id: claims?.user?.id, _role: "admin" });
  if (!isAdmin) {
    return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const checks: Check[] = [];

  // === Database ===
  const dbProbe = await timed(async () => {
    const { error, count } = await admin.from("profiles").select("id", { count: "exact", head: true });
    if (error) throw error;
    return count ?? 0;
  });
  checks.push({
    group: "Database",
    name: "Postgres connection",
    status: dbProbe.err ? "down" : "ok",
    latency_ms: dbProbe.ms,
    detail: dbProbe.err ?? `${dbProbe.value} profiles`,
  });

  // === KPIs ===
  const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
  const activeUsersProbe = await timed(async () => {
    const { data, error } = await admin.from("casino_bets").select("user_id").gte("created_at", fiveMinAgo);
    if (error) throw error;
    return new Set((data ?? []).map((r: any) => r.user_id)).size;
  });
  checks.push({
    group: "KPIs",
    name: "Active users (5min)",
    status: activeUsersProbe.err ? "down" : "ok",
    latency_ms: activeUsersProbe.ms,
    detail: activeUsersProbe.err ?? `${activeUsersProbe.value} online`,
  });

  const wdProbe = await timed(async () => {
    const { count, error } = await admin.from("crypto_withdrawals").select("id", { count: "exact", head: true }).eq("status", "pending");
    if (error) throw error;
    return count ?? 0;
  });
  checks.push({
    group: "KPIs",
    name: "Pending withdrawals",
    status: wdProbe.err ? "down" : (wdProbe.value && wdProbe.value > 10 ? "warn" : "ok"),
    latency_ms: wdProbe.ms,
    detail: wdProbe.err ?? `${wdProbe.value} pending`,
  });

  // === Deposit scanning ===
  const depProbe = await timed(async () => {
    const { data, error } = await admin
      .from("crypto_deposits")
      .select("created_at, chain")
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) throw error;
    return data?.[0];
  });
  if (depProbe.err) {
    checks.push({ group: "Deposits", name: "Deposit scanner", status: "down", latency_ms: depProbe.ms, detail: depProbe.err });
  } else if (!depProbe.value) {
    checks.push({ group: "Deposits", name: "Deposit scanner", status: "warn", latency_ms: depProbe.ms, detail: "No deposits recorded" });
  } else {
    const ageH = (Date.now() - new Date((depProbe.value as any).created_at).getTime()) / 3_600_000;
    checks.push({
      group: "Deposits",
      name: "Last deposit",
      status: ageH > 48 ? "warn" : "ok",
      latency_ms: depProbe.ms,
      detail: `${(depProbe.value as any).chain} · ${ageH.toFixed(1)}h ago`,
    });
  }

  // === Payment gateways (secrets) ===
  const secretCheck = (key: string, group: string, name: string) => {
    const v = Deno.env.get(key);
    checks.push({
      group,
      name,
      status: v && v.length > 4 ? "ok" : "down",
      latency_ms: 0,
      detail: v && v.length > 4 ? "configured" : `${key} missing`,
    });
  };
  secretCheck("PAYPAL_CLIENT_ID", "Payments", "PayPal client id");
  secretCheck("PAYPAL_SECRET", "Payments", "PayPal secret");
  secretCheck("CCAVENUE_MERCHANT_ID", "Payments", "CCAvenue merchant");
  secretCheck("ALCHEMY_BTC_RPC", "Payments", "Alchemy RPC (BTC/ETH)");

  // === Telegram ===
  const tg = await timed(async () => {
    const res = await telegramApi("getMe");
    if (!res.ok) throw new Error(`HTTP ${res.status} via=${res.via}`);
    const j = res.data as any;
    if (!j?.ok) throw new Error(j?.description ?? `HTTP ${res.status}`);
    return `@${j.result?.username} (via ${res.via})`;
  });
  checks.push({
    group: "Telegram",
    name: "Bot connection",
    status: tg.err ? "down" : "ok",
    latency_ms: tg.ms,
    detail: tg.err ?? String(tg.value),
  });

  // === Email (Resend) ===
  const em = await timed(async () => {
    const rk = Deno.env.get("RESEND_API_KEY");
    if (!rk) throw new Error("RESEND_API_KEY missing");

    const r = await fetch("https://api.resend.com/domains", {
      method: "GET",
      headers: { "Authorization": `Bearer ${rk}` },
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    return `${(j.data ?? []).length} domain(s)`;
  });

  checks.push({
    group: "Email",
    name: "Resend connection",
    status: em.err ? "down" : "ok",
    latency_ms: em.ms,
    detail: em.err ?? String(em.value),
  });

  // === Edge functions (parallel, 5s timeout each) ===
  const fnResults = await Promise.all(EDGE_FUNCTIONS.map(pingFunction));
  checks.push(...fnResults);

  const summary = {
    ok: checks.filter((c) => c.status === "ok").length,
    warn: checks.filter((c) => c.status === "warn").length,
    down: checks.filter((c) => c.status === "down").length,
    total: checks.length,
  };

  return new Response(
    JSON.stringify({ generated_at: new Date().toISOString(), summary, checks }),
    { headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
