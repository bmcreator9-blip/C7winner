import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { sendTelegramMessage } from "../_shared/telegram.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function tgSend(chatId: string, text: string) {
  const res = await sendTelegramMessage(chatId, text);
  return res.ok;
}

function fmt(level: string, title: string, body: string, link: string | null) {
  const icon = level === "error" ? "🚨" : level === "warn" ? "⚠️" : level === "success" ? "✅" : "🔔";
  const safe = (s: string) => String(s ?? "").replace(/[<>&]/g, (c) => ({ "<":"&lt;",">":"&gt;","&":"&amp;" }[c]!));
  let msg = `${icon} <b>${safe(title)}</b>\n\n${safe(body)}`;
  if (link) msg += `\n\n${safe(link)}`;
  return msg.slice(0, 3500);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (!Deno.env.get("TELEGRAM_BOT_TOKEN") && Deno.env.get("TELEGRAM_USE_LEGACY_GATEWAY") !== "true") {
    return new Response(JSON.stringify({ error: "TELEGRAM_BOT_TOKEN not configured" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }


  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: auth } } });
  const { data: claims } = await userClient.auth.getUser(auth.replace("Bearer ", ""));
  const uid = claims?.user?.id as string | undefined;
  if (!uid) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  const { data: isAdmin } = await userClient.rpc("has_role", { _user_id: uid, _role: "admin" });
  if (!isAdmin) return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  // Require valid admin PIN session (second factor) — mirrors admin-payouts.
  // Broadcasting to all users is high-impact; JWT alone is insufficient.
  const pinToken = req.headers.get("x-admin-pin-session");
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!pinToken || !UUID_RE.test(pinToken)) {
    return new Response(JSON.stringify({ error: "Admin PIN session required" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const pinAdmin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: pinSession } = await pinAdmin
    .from("admin_pin_sessions")
    .select("user_id, expires_at")
    .eq("token", pinToken)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (!pinSession || pinSession.user_id !== uid) {
    return new Response(JSON.stringify({ error: "PIN session invalid" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }


  let body: any;
  try { body = await req.json(); } catch { return new Response(JSON.stringify({ error: "bad json" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }); }
  const rawMessage = body?.message ? String(body.message).slice(0, 3500) : null;
  const title = String(body?.title ?? "").slice(0, 200);
  const text = String(body?.body ?? "").slice(0, 2000);
  const level = ["info","success","warn","error"].includes(body?.level) ? body.level : "info";
  const link = body?.link ? String(body.link).slice(0, 500) : null;
  const targetUserId = body?.target_user_id ? String(body.target_user_id) : null;
  if (!rawMessage && (!title || !text)) {
    return new Response(JSON.stringify({ error: "message or (title+body) required" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const service = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: recipients, error } = await service.rpc("list_telegram_recipients", { p_target_user_id: targetUserId });
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const message = rawMessage ?? fmt(level, title, text, link);
  let sent = 0, failed = 0;
  const list = (recipients ?? []) as { user_id: string; chat_id: string }[];
  const CHUNK = 20;
  for (let i = 0; i < list.length; i += CHUNK) {
    const slice = list.slice(i, i + CHUNK);
    const results = await Promise.all(slice.map((r) => tgSend(r.chat_id, message)));
    sent += results.filter(Boolean).length;
    failed += results.filter((x) => !x).length;
  }

  await service.from("audit_logs").insert({
    user_id: uid,
    event_type: "telegram_broadcast",
    event_details: { message: message.slice(0, 1000), sent, failed, total: list.length, target_user_id: targetUserId },
    source: "admin",
  });

  return new Response(JSON.stringify({ ok: true, sent, failed, total: list.length }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
