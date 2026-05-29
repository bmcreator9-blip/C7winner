// Telegram channel broadcast engine.
// Cron-invoked every minute. Scans for new big wins, jackpots, promos, and a
// daily leaderboard digest, enqueues rows in telegram_channel_broadcasts, then
// flushes pending rows by posting to each configured channel.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { sendTelegramMessage } from "../_shared/telegram.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function esc(s: unknown) {
  return String(s ?? "").replace(/[<>&]/g, (c) => ({ "<":"&lt;", ">":"&gt;", "&":"&amp;" }[c]!));
}

function fmtBigWin(p: any) {
  return `🎰 <b>BIG WIN!</b>\n\n` +
    `Player <b>${esc(p.username || "Anonymous")}</b> just won <b>$${Number(p.amount).toFixed(2)}</b> on <b>${esc(p.game)}</b>!\n\n` +
    `🔥 Multiplier: <b>${p.multiplier ? Number(p.multiplier).toFixed(2) + "x" : "—"}</b>\n\n` +
    `Play now → https://creator74.com`;
}

function fmtJackpot(p: any) {
  return `💎 <b>JACKPOT HIT!</b>\n\n` +
    `🏆 <b>${esc(p.tier)}</b> jackpot of <b>$${Number(p.amount).toFixed(2)}</b> just dropped!\n\n` +
    `Winner: <b>${esc(p.username || "Anonymous")}</b>\n\n` +
    `Could you be next? → https://creator74.com`;
}

function fmtPromo(p: any) {
  return `🎁 <b>NEW PROMOTION</b>\n\n` +
    `<b>${esc(p.title)}</b>\n${esc(p.description || "")}\n\n` +
    `Claim now → https://creator74.com/dtx/bonus`;
}

function fmtLeaderboard(rows: any[]) {
  const lines = rows.slice(0, 10).map((r, i) =>
    `${["🥇","🥈","🥉"][i] || `${i+1}.`} <b>${esc(r.username || "anon")}</b> — $${Number(r.total_won).toFixed(2)}`
  );
  return `🏆 <b>DAILY LEADERBOARD</b>\n\n${lines.join("\n")}\n\nPlay → https://creator74.com`;
}

async function tgSendChannel(channelHandle: string, text: string) {
  const res = await sendTelegramMessage(channelHandle, text, {
    parse_mode: "HTML",
    disable_web_page_preview: false,
  });
  return { ok: res.ok, status: res.status, data: res.body as any };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Auth: accept service-role OR shared CRON_SECRET in Authorization header.
  const auth = req.headers.get("Authorization") || "";
  const expectedCron = Deno.env.get("CRON_SECRET");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const token = auth.replace("Bearer ", "");
  const okAuth = token && (token === serviceKey || (expectedCron && token === expectedCron));
  if (!okAuth) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  if (!Deno.env.get("TELEGRAM_BOT_TOKEN") && Deno.env.get("TELEGRAM_USE_LEGACY_GATEWAY") !== "true") {
    return new Response(JSON.stringify({ error: "TELEGRAM_BOT_TOKEN not configured" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }


  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const { data: channels } = await db.from("telegram_channels").select("*").eq("enabled", true);
  if (!channels?.length) {
    return new Response(JSON.stringify({ ok: true, note: "no channels" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const enqueued: string[] = [];

  for (const ch of channels) {
    // ---------- BIG WINS ----------
    if (ch.broadcast_big_wins) {
      const threshold = Number(ch.big_win_threshold_usd ?? 50);
      // Query recent wins above threshold not yet broadcast.
      const since = ch.last_big_win_id ? null : new Date(Date.now() - 10 * 60 * 1000).toISOString();
      let q = db.from("casino_transactions")
        .select("id, user_id, amount, metadata, created_at")
        .eq("type", "win")
        .gte("amount", threshold)
        .order("created_at", { ascending: false })
        .limit(20);
      if (since) q = q.gte("created_at", since);
      const { data: wins } = await q;
      if (wins?.length) {
        for (const w of wins) {
          // Dedup via unique index on (channel_id, kind, source_ref)
          const meta = (w as any).metadata || {};
          const ins = await db.from("telegram_channel_broadcasts").insert({
            channel_id: ch.id,
            kind: "big_win",
            source_ref: w.id,
            payload: {
              amount: w.amount,
              game: meta.game || meta.game_type || "Casino",
              multiplier: meta.multiplier ?? null,
              user_id: w.user_id,
            },
          }).select("id").maybeSingle();
          if (ins.data?.id) enqueued.push(ins.data.id);
        }
      }
    }

    // ---------- JACKPOTS ----------
    if (ch.broadcast_jackpots) {
      const { data: jps } = await db.from("jackpot_wins")
        .select("id, user_id, jackpot_tier, amount_won, won_at")
        .order("won_at", { ascending: false })
        .limit(10);
      if (jps?.length) {
        for (const j of jps) {
          await db.from("telegram_channel_broadcasts").insert({
            channel_id: ch.id,
            kind: "jackpot",
            source_ref: j.id,
            payload: {
              amount: j.amount_won,
              tier: j.jackpot_tier,
              user_id: j.user_id,
            },
          });
        }
      }
    }

    // ---------- PROMOS ----------
    if (ch.broadcast_promos) {
      const { data: promos } = await db.from("bonus_campaigns")
        .select("id, name, description, is_active, starts_at")
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(5);
      if (promos?.length) {
        for (const p of promos) {
          await db.from("telegram_channel_broadcasts").insert({
            channel_id: ch.id,
            kind: "promo",
            source_ref: p.id,
            payload: { title: p.name, description: p.description },
          });
        }
      }
    }

    // ---------- DAILY LEADERBOARD (08:00 UTC) ----------
    if (ch.broadcast_leaderboard) {
      const now = new Date();
      const lastAt = ch.last_leaderboard_at ? new Date(ch.last_leaderboard_at) : null;
      const dueToday = now.getUTCHours() === 8 && (!lastAt || (now.getTime() - lastAt.getTime()) > 20 * 3600 * 1000);
      if (dueToday) {
        const { data: lb } = await db.rpc("rpc_daily_leaderboard").maybeSingle().then(
          async () => await db.from("casino_transactions")
            .select("user_id, amount")
            .eq("type", "win")
            .gte("created_at", new Date(Date.now() - 24 * 3600 * 1000).toISOString())
        );
        if (lb?.length) {
          // aggregate
          const totals = new Map<string, number>();
          for (const r of lb as any[]) totals.set(r.user_id, (totals.get(r.user_id) || 0) + Number(r.amount));
          const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
            .map(([user_id, total_won]) => ({ user_id, total_won }));
          await db.from("telegram_channel_broadcasts").insert({
            channel_id: ch.id,
            kind: "leaderboard",
            source_ref: now.toISOString().slice(0, 10),
            payload: { rows: top, date: now.toISOString().slice(0, 10) },
          });
          await db.from("telegram_channels").update({ last_leaderboard_at: now.toISOString() }).eq("id", ch.id);
        }
      }
    }
  }

  // ---------- FLUSH PENDING ----------
  const { data: pending } = await db.from("telegram_channel_broadcasts")
    .select("id, channel_id, kind, payload, attempts")
    .eq("status", "pending")
    .lt("attempts", 3)
    .order("scheduled_at", { ascending: true })
    .limit(30);

  let sent = 0, failed = 0;
  const channelById = new Map(channels.map((c: any) => [c.id, c]));

  for (const b of pending ?? []) {
    const ch: any = channelById.get(b.channel_id);
    if (!ch) continue;

    // enrich payload with username if user_id present
    const p: any = { ...b.payload };
    if (p.user_id) {
      const { data: prof } = await db.from("profiles")
        .select("username, display_name").eq("id", p.user_id).maybeSingle();
      p.username = prof?.display_name || prof?.username || "anon";
    }

    let text = "";
    switch (b.kind) {
      case "big_win": text = fmtBigWin(p); break;
      case "jackpot": text = fmtJackpot(p); break;
      case "promo": text = fmtPromo(p); break;
      case "leaderboard": text = fmtLeaderboard(p.rows || []); break;
      default: text = JSON.stringify(p).slice(0, 1000);
    }

    const res = await tgSendChannel(ch.channel_username, text);
    if (res.ok) {
      sent++;
      await db.from("telegram_channel_broadcasts").update({
        status: "sent",
        sent_at: new Date().toISOString(),
        attempts: b.attempts + 1,
        rendered_text: text,
        telegram_message_id: res.data?.result?.message_id ?? null,
      }).eq("id", b.id);
      // capture channel_chat_id once
      if (!ch.channel_chat_id && res.data?.result?.chat?.id) {
        await db.from("telegram_channels").update({
          channel_chat_id: String(res.data.result.chat.id),
        }).eq("id", ch.id);
      }
    } else {
      failed++;
      const attempts = b.attempts + 1;
      await db.from("telegram_channel_broadcasts").update({
        status: attempts >= 3 ? "failed" : "pending",
        attempts,
        last_error: JSON.stringify(res.data).slice(0, 500),
      }).eq("id", b.id);
    }

    // rate-limit: 1 post / sec / channel is more than safe
    await new Promise((r) => setTimeout(r, 250));
  }

  return new Response(JSON.stringify({ ok: true, enqueued: enqueued.length, sent, failed }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
