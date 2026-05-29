import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { sendTelegramMessage } from "../_shared/telegram.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function sendTelegramNotification(chatId: string, message: string) {
  const res = await sendTelegramMessage(chatId, message);
  if (!res.ok) console.error("Telegram send failed:", res.status, res.error);
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("No authorization header");

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabaseClient.auth.getUser(token);
    
    if (authError || !user) throw new Error("Unauthorized");

    const { amount, token_symbol } = await req.json();

    // Validation
    if (!amount || amount <= 0) {
      throw new Error("Invalid amount");
    }

    if (amount < 10) {
      throw new Error("Minimum withdrawal is $10");
    }

    if (amount > 50000) {
      throw new Error("Maximum single withdrawal is $50,000");
    }

    // Check rate limit (max 5 withdrawals per hour)
    const { data: rateLimitOk } = await supabaseClient.rpc("check_rate_limit", {
      _user_id: user.id,
      _action_type: "withdrawal",
      _max_attempts: 5,
      _window_minutes: 60
    });

    if (!rateLimitOk) {
      throw new Error("Too many withdrawal requests. Please try again later.");
    }

    // Verify primary bank account exists
    const { data: bankAccount, error: bankError } = await supabaseClient
      .from("bank_accounts")
      .select("*")
      .eq("user_id", user.id)
      .eq("is_primary", true)
      .single();

    if (bankError || !bankAccount) {
      throw new Error("No primary bank account found");
    }

    // Atomic balance deduction + pending withdrawal creation (prevents double-spend)
    const { data: txId, error: txError } = await supabaseClient.rpc("create_portfolio_withdrawal", {
      p_token_symbol: token_symbol || "DXC",
      p_amount: amount,
    });
    if (txError) throw new Error(txError.message || "Withdrawal failed");
    const transaction = { id: txId as string };

    // Log audit event
    await supabaseClient.rpc("log_audit_event", {
      _user_id: user.id,
      _event_type: "withdrawal_requested",
      _event_details: {
        amount: amount,
        token: token_symbol || "DXC",
        bank_account_id: bankAccount.id,
        transaction_id: transaction.id
      },
      _ip_address: req.headers.get("x-forwarded-for"),
      _user_agent: req.headers.get("user-agent")
    });

    // Send Telegram notification if user has it enabled
    const { data: profile } = await supabaseClient
      .from("profiles")
      .select("telegram_chat_id, telegram_notifications_enabled")
      .eq("id", user.id)
      .single();

    if (profile?.telegram_chat_id && profile?.telegram_notifications_enabled) {
      const message = `📤 <b>Withdrawal Request Submitted</b>\n\n` +
        `Amount: <b>${amount} ${token_symbol || "DXC"}</b>\n` +
        `Status: <b>Pending</b>\n` +
        `Transaction ID: <code>${transaction.id.slice(0, 8)}...</code>\n\n` +
        `⏳ Your withdrawal is being processed. You'll receive another notification when it's completed.`;
      
      // Send notification (fire and forget)
      sendTelegramNotification(profile.telegram_chat_id, message);
    }

    // Notify admins for large withdrawals (> $10,000)
    const LARGE_TRANSACTION_THRESHOLD = 10000;
    if (amount >= LARGE_TRANSACTION_THRESHOLD) {
      console.log(`Large withdrawal detected: ${amount} ${token_symbol || "DXC"}`);
      try {
        await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-admins`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            event_type: "large_withdrawal",
            event_data: {
              user_email: user.email,
              amount: amount,
              token: token_symbol || "DXC",
              transaction_id: transaction.id,
            },
          }),
        });
      } catch (notifyError) {
        console.error("Failed to notify admins:", notifyError);
      }
    }
    return new Response(JSON.stringify({ 
      success: true,
      transaction_id: transaction.id,
      message: "Withdrawal request submitted successfully" 
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });

  } catch (error) {
    console.error("Withdrawal error:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to process withdrawal";
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});
