import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { sendTelegramMessage as tgSend } from "../_shared/telegram.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Strip any HTML/dangerous chars from values inserted into Telegram HTML messages
function sanitize(input: unknown, maxLen = 200): string {
  return String(input ?? "")
    .replace(/[<>&"']/g, "")
    .slice(0, maxLen);
}

async function sendTelegramMessage(chatId: string, message: string): Promise<boolean> {
  const res = await tgSend(chatId, message);
  return res.ok;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

  // SECURITY: require admin JWT.
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const token = authHeader.replace("Bearer ", "");
  const { data: claims, error: claimsErr } = await userClient.auth.getUser(token);
  if (claimsErr || !claims?.user?.id) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const userId = claims?.user?.id as string;
  const { data: isAdmin } = await userClient.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (!isAdmin) {
    return new Response(JSON.stringify({ error: "Forbidden" }), {
      status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabaseClient = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  try {
    const body = await req.json();
    const event_type = sanitize(body?.event_type, 100);
    const event_data = body?.event_data ?? {};
    if (!event_type) throw new Error("Missing event_type");

    const { data: adminRoles } = await supabaseClient
      .from("user_roles").select("user_id").eq("role", "admin");
    if (!adminRoles?.length) {
      return new Response(JSON.stringify({ success: true, notified: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const adminIds = adminRoles.map((r) => r.user_id);
    const { data: adminProfiles } = await supabaseClient
      .from("profiles")
      .select("id, telegram_chat_id, telegram_notifications_enabled")
      .in("id", adminIds)
      .not("telegram_chat_id", "is", null)
      .eq("telegram_notifications_enabled", true);

    if (!adminProfiles?.length) {
      return new Response(JSON.stringify({ success: true, notified: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userEmail = sanitize(event_data.user_email, 200);
    const fullName = sanitize(event_data.full_name, 100);
    const docType = sanitize(event_data.document_type, 50);
    const amount = sanitize(event_data.amount, 30);
    const tokenSym = sanitize(event_data.token, 20);
    const txId = sanitize(event_data.transaction_id, 64);

    let message = "";
    switch (event_type) {
      case "new_kyc_submission":
        message = `🆕 <b>New KYC Submission</b>\n\nUser: <b>${userEmail || "Unknown"}</b>\nName: <b>${fullName || "N/A"}</b>\nDocument: <b>${docType || "N/A"}</b>`;
        break;
      case "large_deposit":
        message = `💰 <b>Large Deposit Alert</b>\n\nUser: <b>${userEmail}</b>\nAmount: <b>${amount} ${tokenSym || "DXC"}</b>\nTx: <code>${txId.slice(0, 8)}...</code>`;
        break;
      case "large_withdrawal":
        message = `📤 <b>Large Withdrawal Alert</b>\n\nUser: <b>${userEmail}</b>\nAmount: <b>${amount} ${tokenSym || "DXC"}</b>\nTx: <code>${txId.slice(0, 8)}...</code>`;
        break;
      default:
        message = `🔔 <b>Admin Alert</b>\n\nEvent: <b>${event_type}</b>`;
    }

    let notifiedCount = 0;
    for (const admin of adminProfiles) {
      if (admin.telegram_chat_id) {
        const sent = await sendTelegramMessage(admin.telegram_chat_id, message);
        if (sent) notifiedCount++;
      }
    }

    return new Response(JSON.stringify({ success: true, notified: notifiedCount }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("notify-admins error:", error);
    return new Response(JSON.stringify({ error: "Failed to send notifications" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400,
    });
  }
});
