import React, { useEffect, useMemo, useState, lazy, Suspense } from "react";
import { Copy, AlertTriangle, Loader2, ExternalLink, DollarSign, Hexagon, X, CreditCard, Bitcoin, Globe2, ShieldCheck, Smartphone, Wallet } from "lucide-react";

const QRCodeSVG = lazy(async () => {
  const m = await import("qrcode.react");
  return { default: m.QRCodeSVG as unknown as React.ComponentType<any> };
});
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type Chain = "ETH" | "BSC" | "TRON";

const NETWORK_META: Record<Chain, { label: string; standard: string; min: string; confirms: string; uriPrefix?: string }> = {
  ETH:  { label: "Ethereum", standard: "ERC-20", min: "10 USDT", confirms: "15 blocks", uriPrefix: "ethereum:" },
  BSC:  { label: "BNB Chain", standard: "BEP-20", min: "10 USDT", confirms: "15 blocks", uriPrefix: "ethereum:" },
  TRON: { label: "Tron",     standard: "TRC-20", min: "10 USDT", confirms: "20 blocks", uriPrefix: "tron:" },
};

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function DtxFundModal({ open, onClose }: Props) {
  const [addresses, setAddresses] = useState<Record<string, string>>({});
  const [chain, setChain] = useState<Chain>("ETH");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"crypto" | "card" | "upi" | "paypal">("crypto");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const { data: rows } = await supabase
          .from("user_deposit_addresses")
          .select("chain,address");
        const cached: Record<string, string> = {};
        (rows ?? []).forEach((r: any) => { cached[r.chain] = r.address; });
        const needAll = !["ETH", "BSC", "TRON"].every((c) => cached[c]);
        if (!needAll) {
          if (!cancelled) setAddresses(cached);
        } else {
          const { data, error: fnErr } = await supabase.functions.invoke("derive-user-wallet", { body: {} });
          if (fnErr) throw fnErr;
          if (!cancelled && data?.addresses) setAddresses(data.addresses);
          else if (data?.error) throw new Error(data.error);
        }
      } catch (e: any) {
        if (!cancelled) setError(e?.message || "Failed to load addresses");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open]);

  const address = addresses[chain] ?? "";
  const meta = NETWORK_META[chain];
  const truncated = useMemo(() => {
    if (!address) return "";
    if (address.length <= 24) return address;
    return `${address.slice(0, 18)}…${address.slice(-6)}`;
  }, [address]);

  const copy = async () => {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      toast.success("Address copied");
    } catch {
      toast.error("Copy failed");
    }
  };

  const openInWallet = () => {
    if (!address) return;
    const uri = `${meta.uriPrefix ?? ""}${address}`;
    try { window.location.href = uri; } catch { copy(); }
  };

  // Lock body scroll while modal is open — prevents layout damage from background scroll
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    const prevPaddingRight = document.body.style.paddingRight;
    const sbw = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (sbw > 0) document.body.style.paddingRight = `${sbw}px`;
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.paddingRight = prevPaddingRight;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm overscroll-contain"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full sm:max-w-md bg-dtx-bg border-t sm:border border-dtx-border sm:rounded-2xl rounded-t-2xl shadow-2xl animate-in fade-in duration-150 max-h-[85vh] sm:max-h-[92vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-dtx-bg border-b border-dtx-border/60">
          <h2 className="font-display text-base font-bold text-dtx-text">Fund your account</h2>
          <button
            onClick={onClose}
            className="h-8 w-8 rounded-full bg-dtx-panel border border-dtx-border flex items-center justify-center text-dtx-muted hover:text-dtx-text transition"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Method tabs */}
          <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-dtx-panel border border-dtx-border">
            {([
              { id: "crypto", label: "Crypto", Icon: Bitcoin },
              { id: "upi", label: "Card/UPI", Icon: Smartphone },
              { id: "paypal", label: "PayPal", Icon: Wallet },
              { id: "card", label: "Global", Icon: CreditCard },
            ] as const).map(({ id, label, Icon }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex items-center justify-center gap-1 text-[10.5px] font-semibold py-2 rounded-lg transition ${
                  tab === id
                    ? "bg-dtx-mint text-dtx-bg shadow-[0_0_16px_hsl(var(--dtx-mint)/0.35)]"
                    : "text-dtx-muted hover:text-dtx-text"
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>

          {tab === "card" ? (
            <CardTab address={address} loading={loading} />
          ) : tab === "upi" ? (
            <CCAvenueTab />
          ) : tab === "paypal" ? (
            <PayPalTab onSuccess={onClose} />
          ) : (
          <>
          {/* Network tabs */}
          <div className="flex gap-2">
            {(["ETH", "BSC", "TRON"] as Chain[]).map((c) => (
              <button
                key={c}
                onClick={() => setChain(c)}
                className={`flex-1 text-xs font-semibold py-2 rounded-lg border transition-all ${
                  chain === c
                    ? "border-dtx-mint bg-dtx-mint/10 text-dtx-mint"
                    : "border-dtx-border text-dtx-muted hover:text-dtx-text hover:border-dtx-mint/40"
                }`}
              >
                {NETWORK_META[c].standard}
              </button>
            ))}
          </div>

          {/* Asset row */}
          <div className="rounded-2xl border border-dtx-border bg-dtx-panel p-4 flex items-center gap-3">
            <div className="h-11 w-11 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <DollarSign className="h-5 w-5 text-emerald-400" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[10px] uppercase tracking-[0.18em] text-dtx-muted">Asset</div>
              <div className="font-display text-base font-bold text-dtx-text">USDT (Tether)</div>
            </div>
            <span className="text-[10px] font-bold tracking-wider px-2 py-1 rounded-md bg-dtx-mint/10 text-dtx-mint border border-dtx-mint/30">
              ONLY
            </span>
          </div>

          {/* Network row */}
          <div className="rounded-2xl border border-dtx-border bg-dtx-panel p-4 flex items-center gap-3">
            <div className="h-11 w-11 rounded-full bg-blue-500/15 border border-blue-500/30 flex items-center justify-center">
              <Hexagon className="h-5 w-5 text-blue-400" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[10px] uppercase tracking-[0.18em] text-dtx-muted">Network</div>
              <div className="font-display text-base font-bold text-dtx-text">{meta.standard}</div>
            </div>
            <span className="text-[10px] font-bold tracking-wider px-2 py-1 rounded-md bg-dtx-mint/10 text-dtx-mint border border-dtx-mint/30">
              ONLY
            </span>
          </div>

          {/* Warning */}
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 flex gap-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-200/90 leading-relaxed">
              Send <span className="font-bold text-amber-300">USDT on {meta.standard} network only</span>. Any other asset or chain (Ethereum, Tron, BSC, Polygon, etc.) will be permanently lost.
            </p>
          </div>

          {/* QR + address */}
          <div className="rounded-2xl border border-dtx-border bg-dtx-panel p-5 space-y-4">
            <div className="flex justify-center">
              <div className="bg-white rounded-2xl p-4 shadow-lg">
                {address ? (
                  <Suspense fallback={<div className="h-[180px] w-[180px] flex items-center justify-center text-dtx-muted"><Loader2 className="h-6 w-6 animate-spin" /></div>}>
                    <QRCodeSVG
                      value={address}
                      size={180}
                      level="M"
                      bgColor="#ffffff"
                      fgColor="#0a1820"
                      imageSettings={{
                        src: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' fill='%2322d3ee'/></svg>",
                        height: 28,
                        width: 28,
                        excavate: true,
                      }}
                    />
                  </Suspense>
                ) : (
                  <div className="h-[180px] w-[180px] flex items-center justify-center text-dtx-muted">
                    {loading ? <Loader2 className="h-6 w-6 animate-spin" /> : "—"}
                  </div>
                )}
              </div>
            </div>
            <div className="text-center text-[10px] uppercase tracking-[0.22em] text-dtx-muted">
              Scan to deposit
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-[0.18em] text-dtx-muted">
                Your deposit address
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-dtx-border bg-dtx-bg px-3 py-2.5">
                <code className="flex-1 text-xs font-mono text-dtx-mint truncate">
                  {truncated || (loading ? "Generating…" : "—")}
                </code>
                <button
                  onClick={copy}
                  disabled={!address}
                  className="flex items-center gap-1 text-xs text-dtx-muted hover:text-dtx-text transition disabled:opacity-40"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-3">
              {error}
            </div>
          )}

          {/* Info row */}
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-dtx-border bg-dtx-panel/60 p-4">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-dtx-muted">Min</div>
              <div className="text-sm font-semibold text-dtx-text mt-0.5">{meta.min}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-dtx-muted">Confirms</div>
              <div className="text-sm font-semibold text-dtx-text mt-0.5">{meta.confirms}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-dtx-muted">Fee</div>
              <div className="text-sm font-semibold text-emerald-400 mt-0.5">Free</div>
            </div>
          </div>

          {/* CTA */}
          <button
            onClick={openInWallet}
            disabled={!address}
            className="w-full h-12 rounded-xl bg-dtx-mint text-dtx-bg font-bold text-sm flex items-center justify-center gap-2 hover:bg-dtx-mint-bright transition shadow-[0_0_24px_hsl(var(--dtx-mint)/0.35)] disabled:opacity-50 disabled:shadow-none"
          >
            <ExternalLink className="h-4 w-4" />
            Open in Wallet
          </button>
          </>
          )}
        </div>
      </div>
    </div>
  );
}

const TRANSAK_STAGING_KEY = "aed43d7f-eeaf-4f62-9b34-f52c14b8ca4e";

function CardTab({ address, loading }: { address: string; loading: boolean }) {
  const envKey = (import.meta as any).env?.VITE_TRANSAK_API_KEY as string | undefined;
  const isProd = !!envKey;
  const apiKey = envKey || TRANSAK_STAGING_KEY;
  const baseUrl = isProd ? "https://global.transak.com" : "https://staging-global.transak.com";
  const params = new URLSearchParams({
    apiKey,
    environment: isProd ? "PRODUCTION" : "STAGING",
    defaultCryptoCurrency: "USDT",
    cryptoCurrencyList: "USDT",
    themeColor: "00CED1",
    hideMenu: "true",
    disableWalletAddressForm: "true",
    exchangeScreenTitle: "Buy USDT",
  });
  if (address) params.set("walletAddress", address);
  const src = `${baseUrl}/?${params.toString()}`;

  return (
    <div className="space-y-4">
      {/* Badges */}
      <div className="flex flex-wrap gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold px-2.5 py-1 rounded-full bg-dtx-mint/10 text-dtx-mint border border-dtx-mint/30">
          <Globe2 className="h-3 w-3" /> 160+ countries
        </span>
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
          <ShieldCheck className="h-3 w-3" /> KYC handled by Transak
        </span>
        {!isProd && (
          <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/30">
            STAGING
          </span>
        )}
      </div>

      {/* Payment methods */}
      <div className="rounded-2xl border border-dtx-border bg-dtx-panel p-4">
        <div className="text-[10px] uppercase tracking-[0.18em] text-dtx-muted mb-2">Accepted methods</div>
        <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
          {["Visa", "Mastercard", "Apple Pay", "Google Pay", "Bank transfer", "SEPA"].map((m) => (
            <span key={m} className="px-2.5 py-1 rounded-md border border-dtx-border bg-dtx-bg text-dtx-text">
              {m}
            </span>
          ))}
        </div>
        <p className="text-[11px] text-dtx-muted mt-3 leading-relaxed">
          Rates &amp; fees shown live in widget. Funds are sent directly to your USDT deposit address — usually arrives in 5–15 min after payment confirms.
        </p>
      </div>

      {!isProd && (
        <div className="text-[11px] text-amber-300 bg-amber-500/5 border border-amber-500/30 rounded-lg p-3 leading-relaxed">
          Running in <strong>Transak staging</strong> mode. Add <code className="font-mono text-amber-200">VITE_TRANSAK_API_KEY</code> to switch to live card purchases.
        </div>
      )}

      {/* Iframe */}
      <div className="rounded-2xl overflow-hidden border border-dtx-border bg-black relative" style={{ height: 620 }}>
        {!address ? (
          <div className="absolute inset-0 flex items-center justify-center text-dtx-muted text-xs">
            {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Generating your deposit address…"}
          </div>
        ) : (
          <iframe
            src={src}
            title="Transak"
            allow="camera;microphone;payment;accelerometer;gyroscope"
            className="w-full h-full"
          />
        )}
      </div>
    </div>
  );
}

function CCAvenueTab() {
  const [amount, setAmount] = useState<string>("500");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt < 100 || amt > 500000) {
      toast.error("Enter an amount between ₹100 and ₹5,00,000");
      return;
    }
    setSubmitting(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-ccavenue-order", {
        body: { amount: amt, currency: "INR" },
      });
      if (error) throw error;
      if (!data?.encRequest) throw new Error("Gateway returned no payload");

      // Build & auto-submit a hidden form to CCAvenue
      const form = document.createElement("form");
      form.method = "POST";
      form.action = data.gatewayUrl;
      form.style.display = "none";
      const add = (name: string, value: string) => {
        const i = document.createElement("input");
        i.name = name;
        i.value = value;
        form.appendChild(i);
      };
      add("encRequest", data.encRequest);
      add("access_code", data.accessCode);
      document.body.appendChild(form);
      form.submit();
    } catch (e: any) {
      toast.error(e?.message || "Could not start payment");
      setSubmitting(false);
    }
  };

  const presets = [500, 1000, 2500, 5000, 10000];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold px-2.5 py-1 rounded-full bg-dtx-mint/10 text-dtx-mint border border-dtx-mint/30">
          <Smartphone className="h-3 w-3" /> UPI · Cards · Net Banking · Wallets
        </span>
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
          <ShieldCheck className="h-3 w-3" /> Powered by CCAvenue
        </span>
      </div>

      <div className="rounded-2xl border border-dtx-border bg-dtx-panel p-4 space-y-3">
        <div className="text-[10px] uppercase tracking-[0.18em] text-dtx-muted">Amount (INR)</div>
        <div className="flex items-center gap-2 rounded-xl border border-dtx-border bg-dtx-bg px-4 py-3">
          <span className="font-display text-xl font-bold text-dtx-text">₹</span>
          <input
            type="number"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            min={100}
            max={500000}
            className="flex-1 bg-transparent outline-none font-display text-xl font-bold text-dtx-text"
            placeholder="500"
          />
          <span className="text-[10px] font-semibold text-dtx-muted">INR</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <button
              key={p}
              onClick={() => setAmount(String(p))}
              className={`text-[11px] font-semibold px-2.5 py-1 rounded-md border transition ${
                Number(amount) === p
                  ? "border-dtx-mint bg-dtx-mint/10 text-dtx-mint"
                  : "border-dtx-border text-dtx-muted hover:text-dtx-text"
              }`}
            >
              ₹{p.toLocaleString("en-IN")}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-dtx-muted leading-relaxed">
          Min ₹100 · Max ₹5,00,000 per transaction. Credited to your casino balance instantly after payment confirms (~83 INR ≈ 1 USDT).
        </p>
      </div>

      <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 flex gap-2.5">
        <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
        <p className="text-xs text-amber-200/90 leading-relaxed">
          You'll be redirected to CCAvenue's secure checkout. Do not close the window until you return here.
        </p>
      </div>

      <button
        onClick={submit}
        disabled={submitting}
        className="w-full h-12 rounded-xl bg-dtx-mint text-dtx-bg font-bold text-sm flex items-center justify-center gap-2 hover:bg-dtx-mint-bright transition shadow-[0_0_24px_hsl(var(--dtx-mint)/0.35)] disabled:opacity-50 disabled:shadow-none"
      >
        {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
        {submitting ? "Redirecting…" : `Pay ₹${Number(amount || 0).toLocaleString("en-IN")}`}
      </button>
    </div>
  );
}

declare global {
  interface Window { paypal?: any }
}

let paypalSdkPromise: Promise<any> | null = null;
async function loadPayPalSdk(): Promise<any> {
  if (window.paypal) return window.paypal;
  if (paypalSdkPromise) return paypalSdkPromise;
  paypalSdkPromise = (async () => {
    const { data, error } = await supabase.functions.invoke("get-paypal-config");
    if (error || !data?.clientId) throw new Error("PayPal client ID unavailable");
    await new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(data.clientId)}&currency=USD&intent=capture&components=buttons,funding-eligibility&enable-funding=venmo,card`;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error("Failed to load PayPal SDK"));
      document.head.appendChild(s);
    });
    return window.paypal;
  })();
  return paypalSdkPromise;
}

function PayPalTab({ onSuccess }: { onSuccess?: () => void }) {
  const [amount, setAmount] = useState<string>("25");
  const [sdkReady, setSdkReady] = useState(false);
  const [sdkError, setSdkError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const presets = [10, 25, 50, 100, 500];
  const amountRef = useMemo(() => ({ current: amount }), []);
  amountRef.current = amount;

  useEffect(() => {
    let cancelled = false;
    loadPayPalSdk()
      .then(() => { if (!cancelled) setSdkReady(true); })
      .catch((e) => { if (!cancelled) setSdkError(e.message || "SDK load failed"); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!sdkReady || !window.paypal) return;
    const container = document.getElementById("paypal-button-container");
    if (!container) return;
    container.innerHTML = "";
    try {
      window.paypal.Buttons({
        style: { layout: "vertical", color: "blue", shape: "rect", label: "pay", height: 45 },
        createOrder: async () => {
          const amt = Number(amountRef.current);
          if (!Number.isFinite(amt) || amt < 1) {
            toast.error("Enter a valid USD amount (min $1)");
            throw new Error("Invalid amount");
          }
          const { data, error } = await supabase.functions.invoke("create-paypal-order", {
            body: { amount: amt },
          });
          if (error || !data?.orderId) {
            toast.error(error?.message || "Could not create PayPal order");
            throw new Error("create order failed");
          }
          return data.orderId;
        },
        onApprove: async (data: any) => {
          setProcessing(true);
          try {
            const { data: res, error } = await supabase.functions.invoke("capture-paypal-order", {
              body: { orderId: data.orderID },
            });
            if (error || !res?.ok) {
              toast.error(error?.message || res?.error || "Capture failed");
              return;
            }
            toast.success(`Deposit successful: $${res.credited} credited`);
            onSuccess?.();
          } finally {
            setProcessing(false);
          }
        },
        onError: (err: any) => {
          console.error("PayPal error", err);
          toast.error("PayPal payment failed");
        },
        onCancel: () => toast.info("Payment cancelled"),
      }).render("#paypal-button-container");
    } catch (e) {
      console.error(e);
    }
  }, [sdkReady, amount]);

  return (
    <div className="space-y-4">
      {/* Brand header */}
      <div className="rounded-2xl border border-[#0070ba]/40 bg-gradient-to-br from-[#003087]/20 to-[#0070ba]/10 p-5 flex items-center gap-3">
        <div className="h-12 w-12 rounded-xl bg-white flex items-center justify-center shrink-0">
          <span className="font-display font-bold text-[#003087] text-sm leading-none">
            <span className="text-[#003087]">Pay</span><span className="text-[#0070ba]">Pal</span>
          </span>
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] uppercase tracking-[0.18em] text-dtx-muted">Pay with</div>
          <div className="font-display text-base font-bold text-dtx-text">PayPal Checkout</div>
        </div>
        <span className="text-[10px] font-bold tracking-wider px-2 py-1 rounded-md bg-dtx-mint/10 text-dtx-mint border border-dtx-mint/30">
          USD
        </span>
      </div>

      {/* Accepted methods */}
      <div className="rounded-2xl border border-dtx-border bg-dtx-panel p-4">
        <div className="text-[10px] uppercase tracking-[0.18em] text-dtx-muted mb-2">Accepted via PayPal</div>
        <div className="flex flex-wrap gap-2 text-[11px] font-bold">
          {[
            { l: "PayPal", c: "text-[#0070ba] border-[#0070ba]/40" },
            { l: "VISA", c: "text-blue-300 border-blue-400/40" },
            { l: "Mastercard", c: "text-orange-300 border-orange-400/40" },
            { l: "AMEX", c: "text-cyan-300 border-cyan-400/40" },
            { l: "Venmo", c: "text-sky-300 border-sky-400/40" },
          ].map((m) => (
            <span key={m.l} className={`px-2.5 py-1 rounded-md border bg-dtx-bg ${m.c}`}>
              {m.l}
            </span>
          ))}
        </div>
      </div>

      {/* Amount */}
      <div className="rounded-2xl border border-dtx-border bg-dtx-panel p-4 space-y-3">
        <div className="text-[10px] uppercase tracking-[0.18em] text-dtx-muted">Amount (USD)</div>
        <div className="flex items-center gap-2 rounded-xl border border-dtx-border bg-dtx-bg px-4 py-3">
          <span className="font-display text-xl font-bold text-dtx-text">$</span>
          <input
            type="number"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            min={1}
            max={10000}
            className="flex-1 bg-transparent outline-none font-display text-xl font-bold text-dtx-text"
            placeholder="25"
          />
          <span className="text-[10px] font-semibold text-dtx-muted">USD</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <button
              key={p}
              onClick={() => setAmount(String(p))}
              className={`text-[11px] font-semibold px-2.5 py-1 rounded-md border transition ${
                Number(amount) === p
                  ? "border-dtx-mint bg-dtx-mint/10 text-dtx-mint"
                  : "border-dtx-border text-dtx-muted hover:text-dtx-text"
              }`}
            >
              ${p}
            </button>
          ))}
        </div>
      </div>

      {/* Instant credit note */}
      <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-3 flex gap-2.5">
        <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
        <p className="text-xs text-emerald-200/90 leading-relaxed">
          Your balance is credited <strong>instantly</strong> after PayPal confirms the payment. Pay with PayPal balance, debit/credit card, or Venmo.
        </p>
      </div>

      {/* PayPal Smart Buttons */}
      <div className="rounded-2xl border border-dtx-border bg-dtx-panel p-4 min-h-[60px]">
        {sdkError ? (
          <div className="text-xs text-red-400 text-center py-3">{sdkError}</div>
        ) : !sdkReady ? (
          <div className="flex items-center justify-center py-4 text-dtx-muted text-xs gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading PayPal…
          </div>
        ) : null}
        <div id="paypal-button-container" />
        {processing && (
          <div className="flex items-center justify-center pt-2 text-dtx-mint text-xs gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Confirming payment…
          </div>
        )}
      </div>
    </div>
  );
}
