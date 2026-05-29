// Native Apple Pay / Google Pay via Stripe Express Checkout — no PayPal login required.
// Face ID / Touch ID / device biometrics only.
import { useEffect, useRef, useState } from "react";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { supabase } from "@/integrations/supabase/client";

type Props = {
  amount: number;
  method: "applepay" | "googlepay";
  onSuccess?: (amount: number) => void;
  onError?: (msg: string) => void;
};

let stripeCache: Promise<Stripe | null> | null = null;
function loadStripeWithKey(publishableKey: string) {
  // Re-use a single instance; the publishable key should not change at runtime.
  if (!stripeCache) stripeCache = loadStripe(publishableKey);
  return stripeCache;
}

const FALLBACK_PK = (import.meta.env.VITE_PAYMENTS_CLIENT_TOKEN as string) || "";

export function StripeExpressCheckout({ amount, method, onSuccess, onError }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "processing" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let elements: any;
    let element: any;

    (async () => {
      if (!Number.isFinite(amount) || amount < 1) {
        setStatus("idle");
        return;
      }
      setStatus("loading");
      setError(null);
      try {
        // 1) Create PaymentIntent on the server
        const { data, error: invokeErr } = await supabase.functions.invoke("create-stripe-payment-intent", {
          body: { amount, currency: "usd" },
        });
        if (invokeErr || !data?.client_secret) {
          throw new Error((data as any)?.error || invokeErr?.message || "Could not start payment");
        }
        const publishableKey = (data.publishable_key as string) || FALLBACK_PK;
        if (!publishableKey) throw new Error("Stripe publishable key not configured");

        const stripe = await loadStripeWithKey(publishableKey);
        if (!stripe) throw new Error("Stripe failed to load");
        if (cancelled || !containerRef.current) return;

        elements = stripe.elements({ clientSecret: data.client_secret, appearance: { theme: "night" } });
        element = elements.create("expressCheckout", {
          buttonType: { applePay: "plain", googlePay: "plain" },
          buttonTheme: { applePay: "black", googlePay: "black" },
          buttonHeight: 48,
          paymentMethods: {
            applePay: method === "applepay" ? "always" : "never",
            googlePay: method === "googlepay" ? "always" : "never",
            link: "never",
            paypal: "never",
            amazonPay: "never",
            klarna: "never",
          },
        });

        element.on("ready", (e: any) => {
          if (cancelled) return;
          const available = e?.availablePaymentMethods || {};
          const ok = method === "applepay" ? available.applePay : available.googlePay;
          setStatus(ok ? "ready" : "error");
          if (!ok) setError(method === "applepay"
            ? "Apple Pay isn't available on this device/browser. Open in Safari on an Apple device with a card in Wallet."
            : "Google Pay isn't available on this device/browser. Use Chrome on Android with a saved card.");
        });

        element.on("confirm", async () => {
          if (cancelled) return;
          setStatus("processing");
          const { error: confirmErr } = await stripe.confirmPayment({
            elements,
            confirmParams: { return_url: window.location.origin + "/dtx/deposit?stripe=ok" },
            redirect: "if_required",
          });
          if (confirmErr) {
            setStatus("error");
            setError(confirmErr.message || "Payment failed");
            onError?.(confirmErr.message || "Payment failed");
            return;
          }
          // Credit wallet server-side
          const { data: verify, error: verifyErr } = await supabase.functions.invoke("verify-stripe-payment", {
            body: { payment_intent_id: data.payment_intent_id },
          });
          if (verifyErr || !verify?.success) {
            setStatus("error");
            setError((verify as any)?.error || verifyErr?.message || "Verification failed");
            onError?.((verify as any)?.error || "Verification failed");
            return;
          }
          setStatus("ready");
          onSuccess?.(verify.amount ?? amount);
        });

        element.mount(containerRef.current);
      } catch (err: any) {
        if (cancelled) return;
        setStatus("error");
        setError(err?.message || "Failed to load Apple/Google Pay");
        onError?.(err?.message || "Failed to load");
      }
    })();

    return () => {
      cancelled = true;
      try { element?.unmount?.(); } catch {}
    };
  }, [amount, method]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div ref={containerRef} style={{ minHeight: 48, width: "100%" }} />
      {status === "loading" && (
        <div style={{ textAlign: "center", color: "#6688aa", fontSize: 12 }}>
          Loading native {method === "applepay" ? "Apple Pay" : "Google Pay"}…
        </div>
      )}
      {status === "processing" && (
        <div style={{ textAlign: "center", color: "#3dd9a6", fontSize: 13 }}>⏳ Authorizing payment…</div>
      )}
      {error && (
        <div style={{
          background: "rgba(255,107,53,0.08)",
          border: "1px solid rgba(255,107,53,0.35)",
          borderRadius: 10,
          padding: "10px 14px",
          color: "#ffcc88",
          fontSize: 12,
          lineHeight: 1.5,
        }}>
          {error}
        </div>
      )}
      <div style={{ textAlign: "center", color: "#7a6c9c", fontSize: 10, letterSpacing: 1 }}>
        SECURED BY STRIPE · NO ACCOUNT NEEDED · FACE ID / FINGERPRINT
      </div>
    </div>
  );
}

export default StripeExpressCheckout;
