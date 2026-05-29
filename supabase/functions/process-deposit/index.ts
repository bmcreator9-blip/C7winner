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

    // SECURITY: This endpoint credits user balances without on-chain verification.
    // Restrict to admins only. Regular users must use the verified crypto deposit flow.
    const { data: isAdmin, error: roleError } = await supabaseClient.rpc("has_role", {
      _user_id: user.id,
      _role: "admin",
    });
    if (roleError || !isAdmin) {
      return new Response(
        JSON.stringify({ error: "Forbidden: admin role required for manual deposits" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { amount, token_symbol, payment_method } = await req.json();

    // Validation
    if (!amount || amount <= 0) {
      throw new Error("Invalid amount");
    }

    if (amount < 1) {
      throw new Error("Minimum deposit is $1");
    }

    if (amount > 100000) {
      throw new Error("Maximum deposit is $100,000");
    }

    // Check rate limit (max 10 deposits per hour)
    const { data: rateLimitOk } = await supabaseClient.rpc("check_rate_limit", {
      _user_id: user.id,
      _action_type: "deposit",
      _max_attempts: 10,
      _window_minutes: 60
    });

    if (!rateLimitOk) {
      throw new Error("Too many deposit requests. Please try again later.");
    }

    // Check if portfolio exists
    const { data: existingPortfolio } = await supabaseClient
      .from("portfolios")
      .select("*")
      .eq("user_id", user.id)
      .eq("token_symbol", token_symbol || "DXC")
      .single();

    if (existingPortfolio) {
      // Update existing portfolio
      const { error: updateError } = await supabaseClient
        .from("portfolios")
        .update({ 
          amount: parseFloat(existingPortfolio.amount.toString()) + amount,
          updated_at: new Date().toISOString()
        })
        .eq("user_id", user.id)
        .eq("token_symbol", token_symbol || "DXC");

      if (updateError) throw updateError;
    } else {
      // Create new portfolio entry with proper token names
      const tokenNames: { [key: string]: string } = {
        DXC: "DreamCoin", USD: "US Dollar", EUR: "Euro", GBP: "British Pound",
        AED: "UAE Dirham", JPY: "Japanese Yen", CHF: "Swiss Franc", AUD: "Australian Dollar",
        CAD: "Canadian Dollar", NZD: "New Zealand Dollar", SGD: "Singapore Dollar",
        HKD: "Hong Kong Dollar", SEK: "Swedish Krona", NOK: "Norwegian Krone",
        DKK: "Danish Krone", USDT: "Tether", INR: "Indian Rupee", CNY: "Chinese Yuan",
        MXN: "Mexican Peso", BRL: "Brazilian Real", ZAR: "South African Rand",
        TRY: "Turkish Lira", PLN: "Polish Zloty", KRW: "South Korean Won",
        THB: "Thai Baht", MYR: "Malaysian Ringgit", IDR: "Indonesian Rupiah",
        PHP: "Philippine Peso", RUB: "Russian Ruble"
      };
      
      const { error: insertError } = await supabaseClient
        .from("portfolios")
        .insert({
          user_id: user.id,
          token_symbol: token_symbol || "DXC",
          token_name: tokenNames[token_symbol] || token_symbol,
          amount: amount,
        });

      if (insertError) throw insertError;
    }

    // Create transaction record
    const { data: transaction, error: txError } = await supabaseClient
      .from("transactions")
      .insert({
        user_id: user.id,
        type: "deposit",
        to_token: token_symbol || "DXC",
        amount: amount,
        status: "completed",
      })
      .select()
      .single();

    if (txError) throw txError;

    // Log audit event
    await supabaseClient.rpc("log_audit_event", {
      _user_id: user.id,
      _event_type: "deposit_completed",
      _event_details: {
        amount: amount,
        token: token_symbol || "DXC",
        payment_method: payment_method || "internal",
        transaction_id: transaction.id
      },
      _ip_address: req.headers.get("x-forwarded-for"),
      _user_agent: req.headers.get("user-agent")
    });

    // Send user notification (email + bell) - fire and forget
    fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-event`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
      },
      body: JSON.stringify({
        user_id: user.id,
        event: "deposit_credited",
        email: user.email,
        data: {
          amount,
          currency: token_symbol || "DXC",
          chain: payment_method || "internal",
          tx_hash: transaction.id,
        },
      }),
    }).catch((e) => console.error("notify-event failed", e));

    // Send Telegram notification if user has it enabled
    const { data: profile } = await supabaseClient
      .from("profiles")
      .select("telegram_chat_id, telegram_notifications_enabled")
      .eq("id", user.id)
      .single();

    if (profile?.telegram_chat_id && profile?.telegram_notifications_enabled) {
      const newBalance = existingPortfolio 
        ? parseFloat(existingPortfolio.amount.toString()) + amount 
        : amount;
      
      const message = `✅ <b>Deposit Completed</b>\n\n` +
        `Amount: <b>${amount} ${token_symbol || "DXC"}</b>\n` +
        `New Balance: <b>${newBalance.toFixed(2)} ${token_symbol || "DXC"}</b>\n` +
        `Transaction ID: <code>${transaction.id.slice(0, 8)}...</code>\n\n` +
        `💰 Your funds are now available!`;
      
      // Send notification (fire and forget)
      sendTelegramNotification(profile.telegram_chat_id, message);
    }

    // Notify admins for large deposits (> $10,000)
    const LARGE_TRANSACTION_THRESHOLD = 10000;
    if (amount >= LARGE_TRANSACTION_THRESHOLD) {
      console.log(`Large deposit detected: ${amount} ${token_symbol || "DXC"}`);
      try {
        await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-admins`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            event_type: "large_deposit",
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
      new_balance: existingPortfolio 
        ? parseFloat(existingPortfolio.amount.toString()) + amount 
        : amount
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });

  } catch (error) {
    console.error("Deposit error:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to process deposit";
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});
