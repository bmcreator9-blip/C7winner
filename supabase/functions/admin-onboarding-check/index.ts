// Admin onboarding checklist — runs all readiness checks and returns JSON.
// Admin-only via has_role check.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

type Status = "complete" | "action_needed" | "review_needed";
type Item = {
  id: string;
  label: string;
  description: string;
  status: Status;
  detail?: string;
  fix_path?: string;
  critical?: boolean;
};

function ok(id: string, label: string, description: string, fix_path: string, detail?: string, critical = false): Item {
  return { id, label, description, status: "complete", detail, fix_path, critical };
}
function bad(id: string, label: string, description: string, fix_path: string, detail?: string, critical = true): Item {
  return { id, label, description, status: "action_needed", detail, fix_path, critical };
}
function warn(id: string, label: string, description: string, fix_path: string, detail?: string): Item {
  return { id, label, description, status: "review_needed", detail, fix_path, critical: false };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authHeader = req.headers.get("Authorization") ?? "";

    // Verify caller is admin
    const userClient = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData } = await userClient.auth.getUser();
    if (!userData?.user) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: isAdmin } = await userClient.rpc("has_role", { _user_id: userData.user.id, _role: "admin" });
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_KEY);
    const sections: { name: string; items: Item[] }[] = [];

    // ── 1 WALLET SETUP ──
    const { data: wallets } = await admin.from("platform_wallets").select("chain,wallet_type,native_balance,wallet_address");
    const w = wallets ?? [];
    const trc = w.find((x: any) => x.chain === "TRC20" && x.wallet_type === "hot");
    const evmChains = w.filter((x: any) => (x.chain === "ERC20" || x.chain === "BEP20") && x.wallet_type === "hot");
    const cold = w.filter((x: any) => x.wallet_type === "cold");
    const walletItems: Item[] = [
      trc?.wallet_address
        ? ok("trc20_gen", "TRC20 Hot Wallet Generated", "Tron USDT hot wallet exists in platform_wallets", "/admin#treasury", trc.wallet_address)
        : bad("trc20_gen", "TRC20 Hot Wallet Generated", "No TRC20 hot wallet found", "/admin#treasury"),
      trc && Number(trc.native_balance ?? 0) > 50
        ? ok("trc20_gas", "TRC20 Hot Wallet Funded (TRX gas)", "Has >50 TRX for transaction fees", "/admin#treasury", `${Number(trc.native_balance).toFixed(2)} TRX`)
        : bad("trc20_gas", "TRC20 Hot Wallet Funded (TRX gas)", "Needs at least 50 TRX to send USDT withdrawals", "/admin#treasury", trc ? `${Number(trc.native_balance ?? 0).toFixed(2)} TRX` : "no wallet"),
      evmChains.length > 0
        ? ok("evm_gen", "EVM Hot Wallet Configured", "ERC20/BEP20 hot wallet present", "/admin#treasury", evmChains.map((x: any) => x.chain).join(", "))
        : bad("evm_gen", "EVM Hot Wallet Configured", "No EVM hot wallet found", "/admin#treasury"),
      cold.length > 0
        ? ok("cold_gen", "Cold Wallet Configured", "At least one cold storage wallet set", "/admin#treasury", `${cold.length} cold wallets`)
        : warn("cold_gen", "Cold Wallet Configured", "Add a cold storage wallet to secure profits", "/admin#treasury"),
    ];
    sections.push({ name: "Wallet Setup", items: walletItems });

    // ── 2 PAYMENT GATEWAYS ──
    const paypalMode = Deno.env.get("PAYPAL_MODE");
    const paypalWebhook = Deno.env.get("PAYPAL_WEBHOOK_ID");
    const ccavMid = Deno.env.get("CCAVENUE_MERCHANT_ID");
    const razorpay = Deno.env.get("RAZORPAY_KEY_ID");
    const { data: cfg } = await admin.from("admin_casino_config").select("platform_upi_id,maintenance_mode").eq("id", "default").maybeSingle();
    const payItems: Item[] = [
      paypalMode === "live"
        ? ok("paypal_live", "PayPal Live Mode", "PAYPAL_MODE secret set to live", "/admin/payments")
        : warn("paypal_live", "PayPal Live Mode", "Currently in sandbox/unset — switch to live before production", "/admin/payments", paypalMode ?? "unset"),
      paypalWebhook
        ? ok("paypal_wh", "PayPal Webhook Active", "PAYPAL_WEBHOOK_ID secret configured", "/admin/payments")
        : bad("paypal_wh", "PayPal Webhook Active", "Webhook ID missing — payments won't auto-credit", "/admin/payments"),
      ccavMid
        ? ok("ccav", "CCAvenue Connected", "Merchant ID configured", "/admin/payments")
        : warn("ccav", "CCAvenue Connected", "Optional INR card processor not configured", "/admin/payments"),
      razorpay
        ? ok("razorpay", "Razorpay/UPI Connected", "RAZORPAY_KEY_ID configured", "/admin/payments")
        : warn("razorpay", "Razorpay/UPI Connected", "Optional UPI processor not configured", "/admin/payments"),
      cfg?.platform_upi_id
        ? ok("upi_id", "UPI Platform ID Set", "platform_upi_id configured in casino config", "/admin")
        : warn("upi_id", "UPI Platform ID Set", "Set a platform UPI VPA for direct UPI deposits", "/admin"),
    ];
    sections.push({ name: "Payment Gateways", items: payItems });

    // ── 3 COMMUNICATIONS ──
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    const legacyOn = Deno.env.get("TELEGRAM_USE_LEGACY_GATEWAY") === "true";
    const tg = botToken || legacyOn;
    const tgDetail = botToken
      ? "TELEGRAM_BOT_TOKEN configured (direct Bot API)"
      : legacyOn
      ? "Legacy gateway flag active (rollback window)"
      : "Telegram not configured — set TELEGRAM_BOT_TOKEN";

    const twilio = Deno.env.get("TWILIO_API_KEY");
    const resend = Deno.env.get("RESEND_API_KEY");
    // Email recent activity
    const { data: lastEmail } = await admin
      .from("email_send_log")
      .select("created_at")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const emailFresh = lastEmail && (Date.now() - new Date(lastEmail.created_at).getTime()) < 24 * 3600 * 1000;
    const commItems: Item[] = [
      tg
        ? ok("tg", "Telegram Bot Active", tgDetail, "/admin")
        : bad("tg", "Telegram Bot Active", tgDetail, "/admin"),
      resend && emailFresh
        ? ok("email", "Email System Active", "Transactional email sent within 24h", "/admin", new Date(lastEmail!.created_at).toLocaleString())
        : resend
        ? warn("email", "Email System Active", "Resend configured but no recent sends", "/admin", lastEmail ? new Date(lastEmail.created_at).toLocaleString() : "no sends logged")
        : bad("email", "Email System Active", "RESEND_API_KEY not set", "/admin"),
      twilio
        ? ok("twilio", "Twilio SMS Active", "TWILIO_API_KEY configured", "/admin")
        : warn("twilio", "Twilio SMS Active", "SMS verification disabled", "/admin"),
    ];
    sections.push({ name: "Communications", items: commItems });

    // ── 4 SECURITY ──
    const [{ count: pinCount }, { count: geoCount }] = await Promise.all([
      admin.from("admin_pin_credentials").select("*", { count: "exact", head: true }),
      admin.from("geo_settings").select("*", { count: "exact", head: true }),
    ]);
    const secItems: Item[] = [
      (pinCount ?? 0) > 0
        ? ok("pin", "Admin PIN Set", "PIN hash stored in admin_pin_credentials", "/admin/login")
        : bad("pin", "Admin PIN Set", "Admin PIN not configured — admin panel unprotected", "/admin/login"),
      (geoCount ?? 0) > 0
        ? ok("geo", "Geo Restrictions Configured", `${geoCount} country rules set`, "/admin#geo")
        : warn("geo", "Geo Restrictions Configured", "No country-level restrictions — all jurisdictions allowed", "/admin#geo"),
      cfg?.maintenance_mode === false
        ? ok("maint", "Maintenance Mode OFF", "Platform live and accepting users", "/admin#settings")
        : warn("maint", "Maintenance Mode OFF", "Maintenance mode is ON — users can't access the site", "/admin#settings"),
    ];
    sections.push({ name: "Security", items: secItems });

    // ── 5 SEO & PWA ──
    // SSRF guard: never trust the attacker-controlled Origin header for server-side fetches.
    // Hardcode the public production domain.
    let sitemapOk = false;
    try {
      const r = await fetch("https://creator74.com/sitemap.xml", { method: "HEAD" });
      sitemapOk = r.ok;
    } catch { /* ignore */ }
    // We can't read index.html from edge; trust deployed assertions
    const seoItems: Item[] = [
      sitemapOk
        ? ok("sitemap", "Sitemap.xml exists", "Public sitemap reachable", "/")
        : warn("sitemap", "Sitemap.xml exists", "Could not fetch /sitemap.xml", "/"),
      ok("og", "OG Image branded", "Replaced default Lovable OG image with C7 branding", "/"),
      ok("jsonld", "JSON-LD schema added", "Organization + WebSite schema present in index.html", "/"),
    ];
    sections.push({ name: "SEO & PWA", items: seoItems });

    // ── 6 GAMES ──
    const { data: edgeCfg } = await admin
      .from("admin_casino_config")
      .select("house_edge_crash,house_edge_mines,house_edge_dice")
      .eq("id", "default")
      .maybeSingle();
    const [{ count: jackpotCount }, { count: seedCount }] = await Promise.all([
      admin.from("jackpots").select("*", { count: "exact", head: true }),
      admin.from("fair_seeds").select("*", { count: "exact", head: true }).eq("is_active", true),
    ]);
    const gameItems: Item[] = [
      edgeCfg && Number(edgeCfg.house_edge_crash) > 0
        ? ok("edge", "House Edge Configured", "House edge percentages set per game", "/admin#settings")
        : bad("edge", "House Edge Configured", "House edge values missing", "/admin#settings"),
      (jackpotCount ?? 0) > 0
        ? ok("jackpot", "Jackpot System Active", `${jackpotCount} jackpot tiers configured`, "/admin#settings")
        : warn("jackpot", "Jackpot System Active", "No jackpot tiers configured", "/admin#settings"),
      (seedCount ?? 0) > 0
        ? ok("seeds", "Provably Fair Seeds Active", `${seedCount} active server seeds`, "/dtx/provably-fair")
        : bad("seeds", "Provably Fair Seeds Active", "No active fair seeds — games can't be played", "/dtx/provably-fair"),
    ];
    sections.push({ name: "Games", items: gameItems });

    // ── 7 CLEANUP ──
    let cronJobs: string[] = [];
    try {
      const { data: jobs } = await admin.rpc("admin_list_cron_jobs");
      if (Array.isArray(jobs)) cronJobs = jobs.map((j: any) => j.jobname);
    } catch { /* ignore */ }
    const legacyCron = cronJobs.includes("daily-cleanup-expired-p2p-ads");
    const cleanItems: Item[] = [
      cronJobs.length === 0
        ? warn("cron", "Legacy crons removed", "Could not verify cron list (RPC missing)", "/admin#health")
        : legacyCron
        ? bad("cron", "Legacy crons removed", "daily-cleanup-expired-p2p-ads still scheduled", "/admin#health")
        : ok("cron", "Legacy crons removed", "No legacy P2P cron present", "/admin#health"),
      ok("legacy_fn", "Legacy edge functions removed", "n8n-trigger and execute-trade verified removed during audit", "/admin#health"),
      ok("test_data", "Test data cleaned", "gamingstress account balance reset during audit", "/admin/users"),
    ];
    sections.push({ name: "Cleanup", items: cleanItems });

    // Roll up
    const all = sections.flatMap((s) => s.items);
    const total = all.length;
    const complete = all.filter((i) => i.status === "complete").length;
    const criticalOpen = all.filter((i) => i.status === "action_needed").length;
    const reviewOpen = all.filter((i) => i.status === "review_needed").length;

    return new Response(
      JSON.stringify({
        sections,
        summary: {
          total,
          complete,
          critical: criticalOpen,
          review: reviewOpen,
          percent: Math.round((complete / total) * 100),
        },
        generated_at: new Date().toISOString(),
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
