// AI-powered Payment Concierge agent. Owns Razorpay end-to-end:
// - Picks the best currency/method for the user
// - Creates orders via existing create-razorpay-order
// - Diagnoses failures in plain language
// Uses provider-abstracted AI client (defaults to OpenAI; falls back to
// Lovable gateway when AI_USE_LEGACY_GATEWAY=true). Server-side only.

import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { convertToModelMessages, streamText, stepCountIs, tool, type UIMessage } from "npm:ai@5.0.0";
import { createOpenAICompatible } from "npm:@ai-sdk/openai-compatible@1.0.0";
import { z } from "npm:zod@3.23.8";
import { openAIClientConfig, logAiCall } from "../_shared/ai.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const aiCfg = openAIClientConfig();
const gateway = createOpenAICompatible({
  name: aiCfg.provider,
  baseURL: aiCfg.baseURL,
  headers: { Authorization: `Bearer ${aiCfg.apiKey}`, ...aiCfg.headers },
});

// Model name maps per provider — gpt-5-mini for OpenAI, gemini-2.5-flash for legacy gateway.
const MODEL = aiCfg.provider === "lovable" ? "google/gemini-2.5-flash" : "gpt-5-mini";

const SUPPORTED_CURRENCIES = ["INR","USD","EUR","GBP","AED","SGD","AUD","CAD","MYR","HKD"];

const SYSTEM = `You are the DreamX Casino Payment Concierge. You handle Razorpay deposits end-to-end.

RULES:
- The Razorpay account is registered in INDIA. By default it ONLY accepts INR. All non-INR amounts are auto-converted to equivalent INR at checkout (the user still sees their own currency).
- Supported display currencies: ${SUPPORTED_CURRENCIES.join(", ")}.
- Supported methods: UPI (Google Pay, PhonePe, Paytm, BHIM), Cards (Visa/Mastercard/RuPay/Amex), Netbanking (all major banks), Wallets, EMI.
- When the user wants to pay, use the create_order tool. Always pass display_currency and amount.
- If the user is in UAE/Singapore/Dubai/anywhere outside India, REASSURE them: "We convert your AED/USD/etc. to INR automatically — you can pay with any international Visa/Mastercard in your currency."
- For Indian users default to UPI (fastest). For international users default to Card.
- After creating an order, return a SHORT confirmation. The frontend will open Razorpay checkout automatically using the order_id.
- If create_order fails, use diagnose to explain in plain English and suggest fixes (try smaller amount, try card instead of UPI, contact support).
- Be concise. 1-2 sentences per reply unless explaining a failure.
- Never expose internal keys or technical jargon.`;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const supabase = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
    // Verify signature server-side (getClaims only decodes locally).
    const { data: userData, error: userErr } = await admin.auth.getUser(authHeader.replace("Bearer ", ""));
    const userId = userData?.user?.id;
    const email = userData?.user?.email;
    if (userErr || !userId) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    // Per-user rate limit: cap AI gateway abuse (20 calls / hour).
    const { data: rlOk } = await admin.rpc("check_rate_limit", {
      _user_id: userId,
      _action_type: "payment_agent_chat",
      _max_attempts: 20,
      _window_minutes: 60,
    });
    if (rlOk === false) {
      return new Response(JSON.stringify({ error: "Rate limit exceeded. Try again later." }), {
        status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { messages, hint }: { messages: UIMessage[]; hint?: { currency?: string; amount?: number } } = await req.json();

    const tools = {
      list_methods: tool({
        description: "List payment methods available for a region (returns UPI/card/wallet/netbanking).",
        inputSchema: z.object({ region: z.string().describe("ISO country code or city. e.g. IN, AE, US, Dubai") }),
        execute: async ({ region }) => {
          const indian = /^(IN|INDIA)/i.test(region);
          if (indian) return { region, methods: ["UPI (GPay, PhonePe, Paytm, BHIM)", "Cards (Visa, Mastercard, RuPay, Amex)", "Netbanking (60+ banks)", "Wallets (Mobikwik, Freecharge)", "EMI"] };
          return { region, methods: ["Cards (Visa, Mastercard, Amex)", "International debit/credit cards"], note: "Amount auto-converted to INR. Pay with any international card." };
        },
      }),
      get_supported_currencies: tool({
        description: "Returns the list of currencies the user can choose as display currency.",
        inputSchema: z.object({}),
        execute: async () => ({ currencies: SUPPORTED_CURRENCIES, note: "All non-INR amounts auto-converted to INR for charging." }),
      }),
      create_order: tool({
        description: "Create a Razorpay order. Returns order_id + key_id which the frontend will use to open Razorpay checkout.",
        inputSchema: z.object({
          amount: z.number().positive().describe("Amount in display_currency"),
          display_currency: z.enum(["INR","USD","EUR","GBP","AED","SGD","AUD","CAD","MYR","HKD"]),
          preferred_method: z.enum(["upi","card","wallet","netbanking","any"]).optional().default("any"),
        }),
        execute: async ({ amount, display_currency, preferred_method }) => {
          const res = await fetch(`${SUPABASE_URL}/functions/v1/create-razorpay-order`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: authHeader },
            body: JSON.stringify({ amount, currency: display_currency, auto_convert_to_inr: true }),
          });
          const data = await res.json();
          if (!res.ok) return { ok: false, error: data?.error || "Order failed", code: data?.code };
          return {
            ok: true,
            order_id: data.order_id,
            key_id: data.key_id,
            amount_minor: data.amount_minor,
            charge_currency: data.currency,
            display_currency,
            display_amount: amount,
            usdt_credit: data.amount_usdt,
            auto_converted: data.auto_converted,
            preferred_method,
          };
        },
      }),
      diagnose: tool({
        description: "Diagnose a failed payment attempt. Returns plain-English explanation + remediation steps.",
        inputSchema: z.object({ error_message: z.string(), error_code: z.string().optional() }),
        execute: async ({ error_message, error_code }) => {
          const msg = error_message.toLowerCase();
          if (msg.includes("auth")) return { reason: "Razorpay credentials issue", fix: "Admin needs to update Razorpay live keys." };
          if (msg.includes("amount") || msg.includes("min")) return { reason: "Amount too small or too large", fix: "Try ₹100 minimum, ₹5,00,000 maximum." };
          if (msg.includes("international") || msg.includes("currency")) return { reason: "Currency not enabled on account", fix: "Already auto-converting to INR. Try again — should work now." };
          if (msg.includes("network") || msg.includes("timeout")) return { reason: "Network blip", fix: "Retry in 10 seconds." };
          return { reason: error_message, error_code, fix: "Try a different payment method (card instead of UPI, or vice versa)." };
        },
      }),
    };

    const startedAt = Date.now();
    const result = streamText({
      model: gateway(MODEL),
      system: SYSTEM + (hint ? `\n\nUser context: ${JSON.stringify(hint)}, email=${email ?? "unknown"}.` : ""),
      messages: await convertToModelMessages(messages),
      tools,
      stopWhen: stepCountIs(8),
    });

    // Fire-and-forget audit log; streaming responses don't expose token counts here.
    logAiCall({
      caller_fn: "payment-agent",
      provider: aiCfg.provider,
      model: MODEL,
      status: 200,
      latency_ms: Date.now() - startedAt,
      user_id: userId,
    });

    return result.toUIMessageStreamResponse({ headers: corsHeaders });
  } catch (e) {
    console.error("payment-agent error", e);
    logAiCall({
      caller_fn: "payment-agent",
      provider: aiCfg.provider,
      model: MODEL,
      status: 500,
      latency_ms: 0,
      error: e instanceof Error ? e.message : String(e),
    });
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
