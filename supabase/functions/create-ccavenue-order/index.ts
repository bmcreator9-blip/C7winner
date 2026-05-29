import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { createHash, createCipheriv, randomBytes } from "node:crypto";
import { Buffer } from "node:buffer";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MERCHANT_ID = Deno.env.get("CCAVENUE_MERCHANT_ID")!;
const ACCESS_CODE = Deno.env.get("CCAVENUE_ACCESS_CODE")!;
const WORKING_KEY = Deno.env.get("CCAVENUE_ENCRYPTION_KEY")!;

// CCAvenue's official AES-128-CBC scheme (their docs label it "AES" — key is MD5(workingKey))
const IV = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

function ccaEncrypt(plain: string): string {
  const key = createHash("md5").update(WORKING_KEY).digest();
  const cipher = createCipheriv("aes-128-cbc", key, IV);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return enc.toString("hex");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const auth = req.headers.get("Authorization");
    if (!auth) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: auth } } },
    );
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const { amount, currency = "INR" } = await req.json();
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt < 100 || amt > 500000) {
      return new Response(JSON.stringify({ error: "Amount must be between 100 and 500,000" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const orderId = `C7-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const redirectUrl = `${supabaseUrl}/functions/v1/ccavenue-response`;

    // Persist a pending order so ccavenue-response can credit the right user
    const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    await admin.from("ccavenue_orders").insert({
      order_id: orderId,
      user_id: user.id,
      amount: amt,
      currency,
      status: "pending",
    });

    const params: Record<string, string> = {
      merchant_id: MERCHANT_ID,
      order_id: orderId,
      currency,
      amount: amt.toFixed(2),
      redirect_url: redirectUrl,
      cancel_url: redirectUrl,
      language: "EN",
      billing_name: (user.user_metadata?.full_name as string) || user.email?.split("@")[0] || "Player",
      billing_email: user.email || "",
      merchant_param1: user.id,
    };
    const plain = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
    const encRequest = ccaEncrypt(plain);

    return new Response(JSON.stringify({
      encRequest,
      accessCode: ACCESS_CODE,
      orderId,
      gatewayUrl: "https://secure.ccavenue.com/transaction/transaction.do?command=initiateTransaction",
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("create-ccavenue-order", e);
    return new Response(JSON.stringify({ error: e?.message || "Internal error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
