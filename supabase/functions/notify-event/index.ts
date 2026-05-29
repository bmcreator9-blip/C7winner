import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-internal-secret",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const FROM_EMAIL = Deno.env.get("OTP_FROM_EMAIL") || "C7 Casino <noreply@notify.creator74.com>";


type EventType =
  | "login"
  | "signup_welcome"
  | "deposit_credited"
  | "withdrawal_submitted"
  | "withdrawal_approved"
  | "withdrawal_rejected"
  | "big_win"
  | "referral_reward"
  | "referral_welcome";

function maskEmail(e?: string) {
  if (!e || !e.includes("@")) return "your friend";
  const [u, d] = e.split("@");
  const head = u.slice(0, 2);
  return `${head}${"•".repeat(Math.max(2, u.length - 2))}@${d}`;
}

interface Payload {
  user_id: string;
  event: EventType;
  email?: string; // optional override
  data?: Record<string, any>;
}

function escapeHtml(s: string) {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function templateFor(event: EventType, data: Record<string, any> = {}) {
  const brand = "C7 Casino";
  const accent = "#00ff88";
  const accentGlow = "rgba(0,255,136,0.35)";
  const bg = "#041a0a";
  const panel = "#072613";
  const border = "#0c3a1d";

  const wrap = (title: string, intro: string, rows: [string, string][], footer = "", ctaText?: string, ctaUrl?: string) => {
    const rowsHtml = rows
      .map(
        ([k, v]) =>
          `<tr><td style="padding:8px 0;color:#7fa890;font-size:13px;border-bottom:1px solid ${border};">${escapeHtml(
            k,
          )}</td><td style="padding:8px 0;color:#ffffff;font-size:13px;font-weight:600;text-align:right;border-bottom:1px solid ${border};">${escapeHtml(v)}</td></tr>`,
      )
      .join("");
    const cta = ctaText && ctaUrl
      ? `<div style="text-align:center;margin:24px 0 4px;"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:${accent};color:#041a0a;padding:12px 28px;border-radius:8px;font-weight:700;text-decoration:none;font-size:14px;letter-spacing:.03em;text-transform:uppercase;box-shadow:0 0 20px ${accentGlow};">${escapeHtml(ctaText)}</a></div>`
      : "";
    return `<!doctype html><html><body style="margin:0;background:#ffffff;font-family:'Helvetica Neue',Arial,sans-serif;">
<div style="max-width:560px;margin:0 auto;padding:24px;">
  <div style="background:${bg};border-radius:16px;padding:32px;color:#e5f5ec;border:1px solid ${border};">
    <div style="font-size:11px;letter-spacing:.3em;text-transform:uppercase;color:${accent};margin-bottom:10px;font-weight:700;">${brand}</div>
    <h1 style="margin:0 0 10px;font-size:22px;color:#ffffff;font-weight:700;">${escapeHtml(title)}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#a7d0b5;line-height:1.6;">${escapeHtml(intro)}</p>
    <div style="background:${panel};border:1px solid ${border};border-radius:12px;padding:18px;">
      <table style="width:100%;border-collapse:collapse;">${rowsHtml}</table>
    </div>
    ${cta}
    ${footer ? `<p style="margin:20px 0 0;font-size:12px;color:#6b9079;line-height:1.5;">${escapeHtml(footer)}</p>` : ""}
  </div>
  <p style="text-align:center;color:#9ca3af;font-size:11px;margin:16px 0 0;">
    You're receiving this because of activity on your ${brand} account.
  </p>
</div></body></html>`;
  };

  const time = new Date().toUTCString();

  switch (event) {
    case "login":
      return {
        subject: `New login to your ${brand} account`,
        notif: { title: "New login detected", body: `Sign-in at ${time}`, level: "info" },
        html: wrap(
          "New login detected",
          "We noticed a new sign-in to your account. If this was you, no action is needed.",
          [
            ["Time (UTC)", time],
            ["Device", data.device || "Unknown"],
            ["IP address", data.ip || "Unknown"],
          ],
          "If you don't recognize this activity, please secure your account immediately.",
        ),
      };
    case "deposit_credited":
      return {
        subject: `Deposit received: $${data.amount} ${data.currency || "USDT"} added`,
        notif: {
          title: "Deposit credited",
          body: `$${data.amount} ${data.currency || "USDT"} added to your wallet`,
          level: "success",
        },
        html: wrap(
          "Deposit credited",
          "Your deposit has been confirmed and added to your account balance.",
          [
            ["Reference", data.tx_code || "—"],
            ["Amount", `${data.amount} ${data.currency || "USDT"}`],
            ["Chain", data.chain || "—"],
            ["Tx", data.tx_hash ? String(data.tx_hash).slice(0, 24) + "…" : "—"],
            ["Time (UTC)", time],
          ],
        ),
      };
    case "withdrawal_submitted":
      return {
        subject: "Withdrawal request received",
        notif: {
          title: "Withdrawal submitted",
          body: `${data.amount} ${data.currency || "USDT"} on ${data.chain || ""} — ${data.status || "pending"}`,
          level: "info",
        },
        html: wrap(
          "Withdrawal request received",
          "We've received your withdrawal request and it is being processed.",
          [
            ["Reference", data.tx_code || "—"],
            ["Amount", `${data.amount} ${data.currency || "USDT"}`],
            ["Network", data.chain || "—"],
            ["Destination", data.to_address ? String(data.to_address).slice(0, 12) + "…" : "—"],
            ["Status", data.status || "pending"],
            ["Time (UTC)", time],
          ],
        ),
      };
    case "withdrawal_approved":
      return {
        subject: "Withdrawal approved",
        notif: {
          title: "Withdrawal approved",
          body: `${data.amount} ${data.currency || "USDT"} sent to your wallet`,
          level: "success",
        },
        html: wrap(
          "Withdrawal approved",
          "Your withdrawal has been approved and sent to your wallet.",
          [
            ["Reference", data.tx_code || "—"],
            ["Amount", `${data.amount} ${data.currency || "USDT"}`],
            ["Network", data.chain || "—"],
            ["Tx", data.tx_hash ? String(data.tx_hash).slice(0, 24) + "…" : "—"],
            ["Time (UTC)", time],
          ],
        ),
      };
    case "withdrawal_rejected":
      return {
        subject: "Withdrawal rejected",
        notif: {
          title: "Withdrawal rejected",
          body: data.reason || "Your withdrawal was rejected and refunded.",
          level: "warn",
        },
        html: wrap(
          "Withdrawal rejected",
          "Your withdrawal request was not approved. The funds have been returned to your balance.",
          [
            ["Amount", `${data.amount} ${data.currency || "USDT"}`],
            ["Network", data.chain || "—"],
            ["Reason", data.reason || "Not specified"],
            ["Time (UTC)", time],
          ],
        ),
      };
    case "signup_welcome":
      return {
        subject: `Welcome to ${brand} 🎰`,
        notif: {
          title: `Welcome to ${brand}`,
          body: "Your account is ready. Claim your first spin!",
          level: "success",
        },
        html: wrap(
          `Welcome to ${brand}`,
          "Your account is live and ready to play. Explore Aviator, Mines, slots, and live tables — all provably fair.",
          [
            ["Account", data.email || "—"],
            ["Joined (UTC)", time],
            ["Status", "Active"],
          ],
          "Tip: Deposit any amount to unlock daily rewards and the VIP ladder.",
          "Play now",
          data.app_url || "https://dreamcoin74.com/dtx/games",
        ),
      };
    case "big_win":
      return {
        subject: `🎉 Big win! ${data.amount} ${data.currency || "USDT"} at ${data.multiplier || ""}x`,
        notif: {
          title: "Big win!",
          body: `You hit ${data.multiplier || ""}x on ${data.game || "the casino"} — ${data.amount} ${data.currency || "USDT"} credited.`,
          level: "success",
        },
        html: wrap(
          "Congratulations — big win!",
          "A massive win just landed on your account. Your winnings have been credited instantly.",
          [
            ["Game", data.game || "—"],
            ["Bet", `${data.bet || "—"} ${data.currency || "USDT"}`],
            ["Multiplier", `${data.multiplier || "—"}x`],
            ["Payout", `${data.amount} ${data.currency || "USDT"}`],
            ["Time (UTC)", time],
          ],
          "Keep the streak going — bigger jackpots await on the lobby.",
          "Play again",
          data.app_url || "https://dreamcoin74.com/dtx/games",
        ),
      };
    case "referral_reward": {
      const amount = data.amount ?? 5;
      const friend = maskEmail(data.friend_email);
      return {
        subject: `🎉 Your friend joined DreamX! You earned $${amount}`,
        notif: {
          title: "Referral reward credited",
          body: `${friend} made their first deposit — $${amount} USDT added to your wallet.`,
          level: "success",
        },
        html: wrap(
          `🎉 You earned $${amount} USDT!`,
          `Great news — your friend ${friend} just made their first deposit on DreamX. Your referral reward has been credited instantly.`,
          [
            ["Friend", friend],
            ["Reward", `$${amount} USDT`],
            ["Status", "Credited"],
            ["Time (UTC)", time],
          ],
          "Keep sharing your referral link — every qualified friend earns you another $5.",
          "Play now",
          data.app_url || "https://dreamcoin74.com/dtx/games",
        ),
      };
    }
    case "referral_welcome": {
      const amount = data.amount ?? 2;
      return {
        subject: `🎁 Welcome bonus! $${amount} USDT added to your wallet`,
        notif: {
          title: "Welcome referral bonus",
          body: `$${amount} USDT welcome bonus credited to your wallet.`,
          level: "success",
        },
        html: wrap(
          `🎁 Welcome to DreamX — $${amount} on us!`,
          `Thanks for joining via a friend's invite. We've added your welcome bonus to your wallet so you can jump straight into the action.`,
          [
            ["Welcome bonus", `$${amount} USDT`],
            ["Status", "Credited"],
            ["Time (UTC)", time],
          ],
          "Tip: Try Aviator, Mines or our slots — all provably fair.",
          "Play now",
          data.app_url || "https://dreamcoin74.com/dtx/games",
        ),
      };
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    // Internal-only: must present service role key (or matching internal secret)
    const auth = req.headers.get("authorization") || "";
    const internal = req.headers.get("x-internal-secret") || "";
    const token = auth.replace(/^Bearer\s+/i, "");
    if (token !== SERVICE_ROLE && internal !== SERVICE_ROLE) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = (await req.json()) as Payload;
    const { user_id, event, data = {} } = body;
    if (!user_id || !event) throw new Error("user_id and event are required");

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    // Resolve email
    let email = body.email || "";
    if (!email) {
      const { data: u } = await admin.auth.admin.getUserById(user_id);
      email = u?.user?.email || "";
    }

    const tpl = templateFor(event, data);
    if (!tpl) throw new Error(`Unknown event: ${event}`);

    // Insert in-app notification row (RLS bypassed by service role)
    const { error: notifErr } = await admin.from("notifications").insert({
      user_id,
      title: tpl.notif.title,
      body: tpl.notif.body,
      level: tpl.notif.level,
      link: data.link || null,
    });
    if (notifErr) console.error("notification insert failed", notifErr);

    // Send email via Resend HTTP API directly
    let emailSent = false;
    if (email && RESEND_API_KEY) {
      try {
        const resp = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${RESEND_API_KEY}`,
          },
          body: JSON.stringify({
            from: FROM_EMAIL,
            to: [email],
            subject: tpl.subject,
            html: tpl.html,
          }),
        });
        if (!resp.ok) {
          console.error("Resend send failed", resp.status, await resp.text());
        } else {
          emailSent = true;
        }
      } catch (e) {
        console.error("Resend send error", e);
      }
    }


    return new Response(JSON.stringify({ ok: true, email_sent: emailSent }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("notify-event error", e);
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
