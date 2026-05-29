import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { sendTelegramMessage, deriveTelegramWebhookSecret, safeEqual } from "../_shared/telegram.ts";

const APP_URL = Deno.env.get("APP_PUBLIC_URL") || "https://dreamx-flux-dapp-45604.lovable.app";

function esc(s: string) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function tgSend(chatId: string | number, text: string, extra: Record<string, unknown> = {}) {
  await sendTelegramMessage(chatId, text, extra);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const expected = await deriveTelegramWebhookSecret();
  if (!expected) return new Response("missing key", { status: 500 });
  if (!safeEqual(req.headers.get("X-Telegram-Bot-Api-Secret-Token"), expected)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  let update: any;
  try { update = await req.json(); } catch { return new Response("bad json", { status: 400 }); }
  const message = update.message ?? update.edited_message;
  const chatId = message?.chat?.id;
  const text = (message?.text ?? "").trim();
  if (!chatId) return new Response(JSON.stringify({ ok: true }));

  // Resolve linked user
  async function getLinkedUserId(): Promise<string | null> {
    const { data } = await supabase
      .from("profiles")
      .select("id")
      .eq("telegram_chat_id", String(chatId))
      .maybeSingle();
    return (data as any)?.id ?? null;
  }

  try {
    const cmd = text.split(/\s+/)[0].toLowerCase();

    if (cmd === "/start") {
      const parts = text.split(/\s+/);
      const token = parts[1];
      if (!token) {
        await tgSend(chatId,
          `👋 Welcome to <b>C7 Casino</b>!\n\n` +
          `🎰 Provably fair crypto casino — Crash, Mines, Dice, Plinko & more.\n\n` +
          `🔗 <b>Link your account</b> in the app:\n` +
          `Profile → Notifications → Connect Telegram\n\n` +
          `Type /help for all commands.`,
          {
            reply_markup: {
              inline_keyboard: [
                [{ text: "🎮 Open Casino", url: `${APP_URL}/dtx` }],
                [
                  { text: "🚀 Crash", url: `${APP_URL}/dtx/crash` },
                  { text: "💣 Mines", url: `${APP_URL}/dtx/mines` },
                ],
                [
                  { text: "🔗 Link Account", url: `${APP_URL}/dtx/settings/notifications` },
                  { text: "❓ Help", callback_data: "help" },
                ],
              ],
            },
          });
      } else {
        const { data: linkedUser, error } = await supabase.rpc("consume_telegram_link_token", {
          p_token: token,
          p_chat_id: String(chatId),
        });
        if (error || !linkedUser) {
          await tgSend(chatId, "❌ Invalid or expired link code. Please generate a new one in the app.");
        } else {
          await tgSend(chatId, `✅ <b>Account linked!</b>\nYou'll now receive deposit, withdrawal, and big-win alerts.\n\nTry /balance, /deposit, /games. /help for full list.`);
        }
      }
    } else if (cmd === "/help") {
      await tgSend(chatId,
        `<b>C7 Casino Bot</b>\n\n` +
        `/balance — your USDT balance\n` +
        `/deposit — deposit addresses\n` +
        `/withdraw — withdrawal instructions\n` +
        `/games — play games in the app\n` +
        `/history — your last 5 bets\n` +
        `/stop — mute alerts\n` +
        `/resume — resume alerts\n` +
        `/unlink — disconnect this Telegram\n` +
        `/help — this menu`);
    } else if (cmd === "/stop" || cmd === "/mute") {
      await supabase.from("profiles").update({ telegram_notifications_enabled: false })
        .eq("telegram_chat_id", String(chatId));
      await tgSend(chatId, "🔕 Notifications muted. Send /resume to turn them back on.");
    } else if (cmd === "/resume" || cmd === "/unmute") {
      await supabase.from("profiles").update({ telegram_notifications_enabled: true })
        .eq("telegram_chat_id", String(chatId));
      await tgSend(chatId, "🔔 Notifications resumed.");
    } else if (cmd === "/unlink") {
      await supabase.from("profiles").update({ telegram_chat_id: null })
        .eq("telegram_chat_id", String(chatId));
      await tgSend(chatId, "🔓 Telegram unlinked from your account.");
    } else if (cmd === "/balance") {
      const uid = await getLinkedUserId();
      if (!uid) { await tgSend(chatId, "🔗 Account not linked. Send /start to link first."); }
      else {
        const { data: cw } = await supabase.from("casino_wallets")
          .select("balance, currency, total_wagered, total_won")
          .eq("user_id", uid).maybeSingle();
        const bal = Number((cw as any)?.balance ?? 0);
        const wagered = Number((cw as any)?.total_wagered ?? 0);
        const won = Number((cw as any)?.total_won ?? 0);
        await tgSend(chatId,
          `💰 <b>Casino Wallet</b>\n\n` +
          `Balance: <b>${bal.toFixed(2)} USDT</b>\n` +
          `Total wagered: ${wagered.toFixed(2)}\n` +
          `Total won: ${won.toFixed(2)}\n\n` +
          `▶ <a href="${APP_URL}/dtx">Open casino</a>`);
      }
    } else if (cmd === "/deposit") {
      const uid = await getLinkedUserId();
      if (!uid) { await tgSend(chatId, "🔗 Account not linked. Send /start to link first."); }
      else {
        const { data: addrs } = await supabase
          .from("user_wallets")
          .select("chain, address")
          .eq("user_id", uid);
        if (!addrs?.length) {
          await tgSend(chatId,
            `📥 <b>Deposit</b>\n\nYour deposit addresses haven't been generated yet.\nOpen the app and visit <b>Wallet → Deposit</b> once to create them:\n\n${APP_URL}/dashboard`);
        } else {
          const lines = addrs.map((a: any) => `• <b>${esc(a.chain)}</b>\n<code>${esc(a.address)}</code>`).join("\n\n");
          await tgSend(chatId,
            `📥 <b>Deposit Addresses</b>\n\n${lines}\n\n` +
            `⚠️ Send only on the matching network. Min deposit: 1 USDT.\n` +
            `▶ <a href="${APP_URL}/dashboard">Open in app (QR codes)</a>`);
        }
      }
    } else if (cmd === "/withdraw") {
      await tgSend(chatId,
        `📤 <b>Withdrawals</b>\n\n` +
        `For security, withdrawals must be initiated in the app (PIN + 2FA required).\n\n` +
        `▶ <a href="${APP_URL}/dashboard">Open Wallet → Withdraw</a>\n\n` +
        `Minimum: 10 USDT • Max single: 50,000 USDT`);
    } else if (cmd === "/games") {
      await tgSend(chatId,
        `🎮 <b>Play C7 Games</b>\n\n` +
        `🚀 <a href="${APP_URL}/dtx/games/crash">Crash</a>\n` +
        `💣 <a href="${APP_URL}/dtx/games/mines">Mines</a>\n` +
        `🎲 <a href="${APP_URL}/dtx/games/dice">Dice</a>\n` +
        `🟢 <a href="${APP_URL}/dtx/games/plinko">Plinko</a>\n` +
        `🎡 <a href="${APP_URL}/dtx/games/wheel">Wheel</a>\n` +
        `📈 <a href="${APP_URL}/dtx/games/limbo">Limbo</a>\n` +
        `🎰 <a href="${APP_URL}/dtx/games/hilo">Hi-Lo</a>\n` +
        `🪙 <a href="${APP_URL}/dtx/games/coinflip">Coinflip</a>`);
    } else if (cmd === "/history") {
      const uid = await getLinkedUserId();
      if (!uid) { await tgSend(chatId, "🔗 Account not linked. Send /start to link first."); }
      else {
        const { data: bets } = await supabase
          .from("casino_bets")
          .select("game_type, bet_amount, payout, is_win, created_at")
          .eq("user_id", uid)
          .order("created_at", { ascending: false })
          .limit(5);
        if (!bets?.length) {
          await tgSend(chatId, "📊 No bets yet. /games to start playing!");
        } else {
          const rows = bets.map((b: any) => {
            const icon = b.is_win ? "✅" : "❌";
            const amt = Number(b.bet_amount).toFixed(2);
            const pay = Number(b.payout || 0).toFixed(2);
            return `${icon} <b>${esc(b.game_type)}</b> — bet ${amt}, payout ${pay}`;
          }).join("\n");
          await tgSend(chatId, `📊 <b>Last 5 bets</b>\n\n${rows}\n\n▶ <a href="${APP_URL}/dtx">Play more</a>`);
        }
      }
    } else if (text.startsWith("/")) {
      await tgSend(chatId, "❓ Unknown command. Type /help to see what I can do.");
    }
  } catch (e) {
    console.error("telegram-webhook error:", e);
  }

  return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
});
