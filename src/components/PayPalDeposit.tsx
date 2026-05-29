import { useEffect, useRef, useState } from "react";
import { initPayPalSDK, getEligibleMethods, createOrder, captureOrder } from "@/lib/paypal-v6";

type Method = "applepay" | "googlepay" | "paypal" | "card" | "paylater";

type Props = {
  amount: number;
  currency?: string;
  onSuccess?: (data: any) => void;
  onError?: (err: any) => void;
  disabled?: boolean;
  /** If set, render only this single method (used by the new per-method tabs). */
  only?: Method;
};

export function PayPalDeposit({ amount, currency = "USD", onSuccess, onError, disabled, only }: Props) {
  const [loading, setLoading] = useState(true);
  const [methods, setMethods] = useState<any>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // bumping sessionKey forces fresh OneTimePaymentSession + CardFields remount
  const [sessionKey, setSessionKey] = useState(0);
  const [retrying, setRetrying] = useState(false);

  // refs so handlers always see the latest amount/currency without rebinding sessions.
  const amountRef = useRef(amount);
  const currencyRef = useRef(currency);
  amountRef.current = amount;
  currencyRef.current = currency;

  const sessionOptions = {
    async onApprove(data: any) {
      setProcessing(true);
      try {
        const result = await captureOrder(data.orderId);
        setFailed(false);
        onSuccess?.(result);
      } catch (err: any) {
        setError(err?.message || "Payment capture failed");
        setFailed(true);
        onError?.(err);
      } finally {
        setProcessing(false);
      }
    },
    onCancel() {
      setProcessing(false);
      setError("Payment cancelled");
      setFailed(true);
    },
    onError(err: any) {
      setProcessing(false);
      setError(err?.message || "Payment failed");
      setFailed(true);
      onError?.(err);
    },
  };

  const loadEligibility = async (signal?: { cancelled: boolean }) => {
    setLoading(true);
    setError(null);
    try {
      const eligible = await getEligibleMethods(currencyRef.current);
      if (!signal?.cancelled) setMethods(eligible);
    } catch (err: any) {
      if (!signal?.cancelled) {
        setError(err?.message || "Failed to load payment methods");
        setFailed(true);
      }
    } finally {
      if (!signal?.cancelled) setLoading(false);
    }
  };

  useEffect(() => {
    const signal = { cancelled: false };
    loadEligibility(signal);
    return () => { signal.cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currency]);

  const handleRetry = async () => {
    setRetrying(true);
    setError(null);
    setFailed(false);
    setMethods(null);
    try {
      await loadEligibility();
      // force brand-new OneTimePaymentSession + CardFields instance
      setSessionKey((k) => k + 1);
    } finally {
      setRetrying(false);
    }
  };

  const ensureAmount = (): boolean => {
    const a = Number(amountRef.current);
    if (!Number.isFinite(a) || a <= 0) {
      setError("Enter a valid amount first");
      return false;
    }
    return true;
  };

  const runSession = async (
    factory: (sdk: any) => any,
    extraStartArgs: any[] = [],
  ) => {
    if (!ensureAmount()) return;
    setError(null);
    setFailed(false);
    try {
      const sdk = await initPayPalSDK();
      const session = factory(sdk);
      await session.start(
        ...extraStartArgs,
        createOrder(amountRef.current, currencyRef.current),
      );
    } catch (err: any) {
      setError(err?.message || "Payment failed to start");
      setFailed(true);
      onError?.(err);
    }
  };

  const handlePayPal    = () => runSession((sdk) => sdk.createPayPalOneTimePaymentSession(sessionOptions), [{ presentationMode: "auto" }]);
  const handlePayLater  = () => runSession((sdk) => sdk.createPayLaterOneTimePaymentSession(sessionOptions), [{ presentationMode: "auto" }]);
  const handleApplePay  = () => runSession((sdk) => sdk.createApplePaySession(sessionOptions));
  const handleGooglePay = () => runSession((sdk) => sdk.createGooglePaySession(sessionOptions));

  if (loading) {
    return (
      <div style={{ textAlign: "center", padding: 20, color: "#6688aa", fontSize: 12 }}>
        {retrying ? "Re-checking eligibility…" : "Loading payment methods…"}
      </div>
    );
  }

  const dim = disabled || processing;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, opacity: disabled ? 0.5 : 1, pointerEvents: disabled ? "none" : "auto" }}>
      {error && (
        <div style={{
          background: "rgba(255,107,53,0.08)",
          border: "1px solid rgba(255,107,53,0.35)",
          borderRadius: 10,
          padding: "10px 14px",
          color: "#ffcc88",
          fontSize: 12,
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}>
          <span>{error}</span>
          {failed && (
            <button
              onClick={handleRetry}
              disabled={retrying}
              style={{
                alignSelf: "flex-start",
                background: "linear-gradient(135deg,#3dd9a6,#ffcc00)",
                border: "none",
                borderRadius: 8,
                padding: "8px 14px",
                color: "#000",
                fontWeight: 900,
                fontSize: 12,
                cursor: retrying ? "not-allowed" : "pointer",
              }}
            >
              {retrying ? "Retrying…" : "↺ Try Again"}
            </button>
          )}
        </div>
      )}

      {/* Apple Pay — official Apple-branded web component rendered by PayPal SDK v6 */}
      {(!only || only === "applepay") && methods?.isEligible?.("applepay") && (
        <applepay-button
          buttonstyle="black"
          type="pay"
          locale="en-US"
          onClick={handleApplePay}
          style={{
            display: "block",
            width: "100%",
            height: 48,
            cursor: "pointer",
            // Apple's official CSS custom properties for the native pill
            ["--apple-pay-button-width" as any]: "100%",
            ["--apple-pay-button-height" as any]: "48px",
            ["--apple-pay-button-border-radius" as any]: "12px",
            ["--apple-pay-button-padding" as any]: "0px 0px",
          }}
        />
      )}

      {/* Google Pay — official Google-branded web component rendered by PayPal SDK v6 */}
      {(!only || only === "googlepay") && methods?.isEligible?.("googlepay") && (
        <googlepay-button
          buttoncolor="black"
          buttontype="pay"
          buttonlocale="en"
          buttonsizemode="fill"
          onClick={handleGooglePay}
          style={{
            display: "block",
            width: "100%",
            height: 48,
            borderRadius: 12,
            overflow: "hidden",
            cursor: "pointer",
          }}
        />
      )}

      {/* PayPal */}
      {(!only || only === "paypal") && methods?.isEligible?.("paypal") && (
        <button
          onClick={handlePayPal}
          disabled={dim}
          style={{
            width: "100%",
            background: "#0070BA",
            border: "none",
            borderRadius: 12,
            padding: 14,
            color: "#fff",
            fontWeight: 900,
            fontSize: 15,
            cursor: dim ? "not-allowed" : "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          🅿️ Pay with PayPal
        </button>
      )}

      {/* Pay Later */}
      {(!only || only === "paylater") && methods?.isEligible?.("paylater") && (
        <button
          onClick={handlePayLater}
          disabled={dim}
          style={{
            width: "100%",
            background: "#003087",
            border: "none",
            borderRadius: 12,
            padding: 14,
            color: "#fff",
            fontWeight: 900,
            fontSize: 15,
            cursor: dim ? "not-allowed" : "pointer",
          }}
        >
          💳 Pay Later
        </button>
      )}

      {/* Card Fields */}
      {(!only || only === "card") && methods?.isEligible?.("card") && (
        <CardFieldsForm
          key={sessionKey}
          amount={amountRef}
          currency={currencyRef}
          sessionOptions={sessionOptions}
        />
      )}

      {/* Empty state when the requested method is not eligible on this device */}
      {only && methods && !methods?.isEligible?.(only) && (
        <div style={{
          background: "rgba(255,255,255,0.04)",
          border: "1px dashed rgba(255,107,53,0.35)",
          borderRadius: 12,
          padding: 16,
          color: "#a99cc7",
          fontSize: 12,
          textAlign: "center",
          lineHeight: 1.5,
        }}>
          {only === "applepay" && "Apple Pay is only available in Safari on an Apple device."}
          {only === "googlepay" && "Google Pay is only available in Chrome / on Android."}
          {only === "card" && "Card payments aren't available for this currency."}
          {only === "paypal" && "PayPal isn't available for this currency."}
        </div>
      )}

      {processing && (
        <div style={{ textAlign: "center", padding: 12, color: "#3dd9a6", fontSize: 13 }}>
          ⏳ Processing payment…
        </div>
      )}
    </div>
  );
}

/* ====== Card Fields (SDK v6 hosted card inputs) ====== */
function CardFieldsForm({
  amount, currency, sessionOptions,
}: {
  amount: React.MutableRefObject<number>;
  currency: React.MutableRefObject<string>;
  sessionOptions: any;
}) {
  const [processing, setProcessing] = useState(false);
  const cardFieldsRef = useRef<any>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const sdk = await initPayPalSDK();
      if (cancelled) return;
      const cardFields = sdk.CardFields({
        ...sessionOptions,
        style: {
          input: { "font-size": "14px", "font-family": "monospace", color: "#ffffff" },
          ":focus": { color: "#3dd9a6" },
          ".valid": { color: "#3dd9a6" },
          ".invalid": { color: "#ff3355" },
        },
        createOrder: () => createOrder(amount.current, currency.current).then((r) => r.orderId),
      });
      cardFieldsRef.current = cardFields;
      if (!cardFields.isEligible()) return;
      cardFields.NumberField().render("#card-number");
      cardFields.CVVField().render("#card-cvv");
      cardFields.ExpiryField().render("#card-expiry");
      cardFields.NameField().render("#card-name");
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    if (!cardFieldsRef.current) return;
    setProcessing(true);
    try { await cardFieldsRef.current.submit(); }
    finally { setProcessing(false); }
  };

  return (
    <div style={{
      background: "rgba(0,0,0,0.3)",
      border: "1px solid rgba(255,255,255,0.1)",
      borderRadius: 16,
      padding: 18,
    }}>
      <div style={{
        fontSize: 10, color: "#6688aa", letterSpacing: 2, marginBottom: 14, fontWeight: 700,
      }}>💳 PAY WITH CARD</div>

      <div style={{ marginBottom: 10 }}>
        <label style={labelStyle}>NAME ON CARD</label>
        <div id="card-name" style={fieldStyle} />
      </div>
      <div style={{ marginBottom: 10 }}>
        <label style={labelStyle}>CARD NUMBER</label>
        <div id="card-number" style={fieldStyle} />
      </div>
      <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
        <div style={{ flex: 1 }}>
          <label style={labelStyle}>EXPIRY</label>
          <div id="card-expiry" style={fieldStyle} />
        </div>
        <div style={{ width: 90 }}>
          <label style={labelStyle}>CVV</label>
          <div id="card-cvv" style={fieldStyle} />
        </div>
      </div>

      <button
        onClick={submit}
        disabled={processing}
        style={{
          width: "100%",
          background: processing ? "rgba(255,255,255,0.1)" : "linear-gradient(135deg,#3dd9a6,#00cc66)",
          border: "none",
          borderRadius: 12,
          padding: 14,
          color: processing ? "#666" : "#000",
          fontWeight: 900,
          fontSize: 15,
          cursor: processing ? "not-allowed" : "pointer",
          fontFamily: "inherit",
          letterSpacing: 1,
        }}
      >
        {processing ? "⏳ Processing…" : `Pay ${currency.current} ${amount.current}`}
      </button>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  fontSize: 9, color: "#6688aa", letterSpacing: 2, marginBottom: 6, display: "block", fontWeight: 700,
};
const fieldStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.05)",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 10,
  padding: "12px 14px",
  height: 44,
};

export default PayPalDeposit;
