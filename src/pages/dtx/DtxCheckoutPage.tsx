import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Globe, ShieldCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import DtxAuthShell from "@/components/DtxAuthShell";
import PaymentConcierge from "@/components/dtx/PaymentConcierge";

// UONO palette
const BG = "#0a0a0a";
const SURFACE = "#141414";
const CARD = "#1a1a1a";
const BORDER = "rgba(255,141,42,0.18)";
const TEXT = "#f5f5f5";
const DIM = "#9aa0a6";
const PRIMARY = "#ff8d2a";
const MINT = "#3dd9a6";
const GOLD = "#ffcc00";

const RZP_SDK_URL = "https://checkout.razorpay.com/v1/checkout.js";

type Currency = {
  code: string;
  name: string;
  symbol: string;
  flag: string;
  usdtRate: number; // USDT per 1 unit
  min: number;
  max: number;
  presets: number[];
};

const CURRENCIES: Currency[] = [
  { code: "INR", name: "Indian Rupee",  symbol: "₹",  flag: "🇮🇳", usdtRate: 1 / 83, min: 100,   max: 500000, presets: [500, 1000, 2500, 5000] },
  { code: "USD", name: "US Dollar",     symbol: "$",  flag: "🇺🇸", usdtRate: 1,       min: 1,     max: 5000,   presets: [10, 25, 50, 100] },
  { code: "EUR", name: "Euro",          symbol: "€",  flag: "🇪🇺", usdtRate: 1.08,    min: 1,     max: 5000,   presets: [10, 25, 50, 100] },
  { code: "GBP", name: "British Pound", symbol: "£",  flag: "🇬🇧", usdtRate: 1.27,    min: 1,     max: 5000,   presets: [10, 25, 50, 100] },
  { code: "AED", name: "UAE Dirham",    symbol: "د.إ", flag: "🇦🇪", usdtRate: 0.27,    min: 4,     max: 18000,  presets: [50, 100, 250, 500] },
  { code: "SGD", name: "Singapore $",   symbol: "S$", flag: "🇸🇬", usdtRate: 0.74,    min: 2,     max: 6500,   presets: [20, 50, 100, 250] },
  { code: "AUD", name: "Australian $",  symbol: "A$", flag: "🇦🇺", usdtRate: 0.66,    min: 2,     max: 7500,   presets: [20, 50, 100, 250] },
  { code: "CAD", name: "Canadian $",    symbol: "C$", flag: "🇨🇦", usdtRate: 0.73,    min: 2,     max: 6800,   presets: [20, 50, 100, 250] },
  { code: "MYR", name: "Malaysian RM",  symbol: "RM", flag: "🇲🇾", usdtRate: 0.21,    min: 5,     max: 23000,  presets: [50, 100, 250, 500] },
  { code: "HKD", name: "Hong Kong $",   symbol: "HK$", flag: "🇭🇰", usdtRate: 0.13,   min: 10,    max: 38000,  presets: [100, 250, 500, 1000] },
];

function loadRazorpay(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as any).Razorpay) return resolve(true);
    const existing = document.querySelector(`script[src="${RZP_SDK_URL}"]`);
    if (existing) { existing.addEventListener("load", () => resolve(true)); return; }
    const s = document.createElement("script");
    s.src = RZP_SDK_URL;
    s.async = true;
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
}

function CheckoutInner() {
  const navigate = useNavigate();
  const [currency, setCurrency] = useState<Currency>(CURRENCIES[0]);
  const [amount, setAmount] = useState<string>("500");
  const [loading, setLoading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  // Reset to a sensible preset when switching currency
  useEffect(() => {
    setAmount(String(currency.presets[1] ?? currency.min));
  }, [currency.code]);

  const amountNum = Number(amount) || 0;
  const usdtAmount = useMemo(
    () => Math.max(0, amountNum * currency.usdtRate),
    [amountNum, currency.usdtRate],
  );

  const handlePay = async (preferMethod?: "upi" | "wallet" | "card") => {
    if (amountNum < currency.min) {
      toast.error(`Minimum ${currency.symbol}${currency.min}`); return;
    }
    if (amountNum > currency.max) {
      toast.error(`Maximum ${currency.symbol}${currency.max.toLocaleString()}`); return;
    }
    setLoading(true);
    try {
      const sdkOk = await loadRazorpay();
      if (!sdkOk) throw new Error("Failed to load Razorpay");

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Please sign in");

      const { data, error } = await supabase.functions.invoke("create-razorpay-order", {
        body: { amount: amountNum, currency: currency.code },
      });
      if (error || !data?.order_id) throw new Error(data?.error || error?.message || "Order failed");

      const rzpOpts: any = {
        key: data.key_id,
        amount: data.amount_minor,
        currency: data.currency,
        name: "DreamX Casino",
        description: `Add $${Number(data.amount_usdt).toFixed(2)} USDT`,
        image: "https://dreamcoin74.com/icon-512.png",
        order_id: data.order_id,
        prefill: { email: data.email || user.email || "", method: preferMethod },
        theme: { color: PRIMARY },
      };
      // Restrict to the chosen rail when user tapped a quick-pay button
      if (preferMethod === "upi") {
        rzpOpts.method = { upi: true, card: false, wallet: false, netbanking: false, emi: false, paylater: false };
      } else if (preferMethod === "wallet") {
        rzpOpts.method = { wallet: true, upi: false, card: false, netbanking: false, emi: false, paylater: false };
      } else if (preferMethod === "card") {
        rzpOpts.method = { card: true, upi: false, wallet: false, netbanking: false, emi: false, paylater: false };
      }
      rzpOpts.handler = async (resp: any) => {
        try {
          const { data: vData, error: vErr } = await supabase.functions.invoke(
            "verify-razorpay-payment",
            {
              body: {
                razorpay_order_id: resp.razorpay_order_id,
                razorpay_payment_id: resp.razorpay_payment_id,
                razorpay_signature: resp.razorpay_signature,
              },
            },
          );
          if (vErr || !vData?.ok) {
            toast.error(vData?.error || "Verification pending — wallet will credit shortly");
          } else {
            toast.success(`Credited $${Number(vData.amount_usdt).toFixed(2)} USDT`);
            navigate("/dtx/wallet");
          }
        } catch (e: any) {
          toast.error("Verification failed — contact support if not credited in 5 min");
        } finally {
          setLoading(false);
        }
      };
      rzpOpts.modal = { ondismiss: () => setLoading(false) };
      const rzp = new (window as any).Razorpay(rzpOpts);
      rzp.on("payment.failed", (resp: any) => {
        toast.error(resp?.error?.description || "Payment failed");
        setLoading(false);
      });
      rzp.open();
    } catch (e: any) {
      toast.error(e?.message || "Failed to start payment");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen pb-32" style={{ background: BG, color: TEXT, fontFamily: "DM Sans, system-ui, sans-serif" }}>
      {/* Header */}
      <div className="sticky top-0 z-30 backdrop-blur-md" style={{ background: `${BG}cc`, borderBottom: `1px solid ${BORDER}` }}>
        <div className="mx-auto max-w-md px-4 py-3 flex items-center gap-3">
          <Link to="/dtx/wallet" className="rounded-full p-2" style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <h1 className="text-base font-extrabold" style={{ fontFamily: "Syne, sans-serif" }}>Global Checkout</h1>
        </div>
      </div>

      <div className="mx-auto max-w-md px-4 pt-5 space-y-5">
        {/* Hero card */}
        <div className="rounded-2xl p-5" style={{
          background: `linear-gradient(135deg, ${PRIMARY}1f, ${MINT}14)`,
          border: `1px solid ${PRIMARY}55`,
        }}>
          <div className="flex items-center gap-2 mb-1">
            <Globe className="h-4 w-4" style={{ color: PRIMARY }} />
            <span className="text-xs font-bold uppercase tracking-wider" style={{ color: PRIMARY }}>
              Pay in any currency
            </span>
          </div>
          <div className="text-lg font-extrabold leading-tight" style={{ color: TEXT, fontFamily: "Syne, sans-serif" }}>
            Deposit instantly with cards, UPI, wallets & netbanking
          </div>
          <div className="text-xs mt-1" style={{ color: DIM }}>
            10 currencies supported · auto-credited as USDT
          </div>
        </div>

        {/* AI Payment Concierge — owns Razorpay end-to-end */}
        <PaymentConcierge hint={{ currency: currency.code, amount: amountNum }} />


        {/* Currency selector */}
        <div>
          <label className="text-xs font-bold uppercase tracking-wider mb-2 block" style={{ color: DIM }}>
            Currency
          </label>
          <button
            onClick={() => setPickerOpen(o => !o)}
            className="w-full rounded-xl px-4 py-3 flex items-center justify-between"
            style={{ background: CARD, border: `1px solid ${BORDER}` }}
          >
            <div className="flex items-center gap-3">
              <span className="text-2xl">{currency.flag}</span>
              <div className="text-left">
                <div className="font-bold text-sm">{currency.code} · {currency.name}</div>
                <div className="text-[10px]" style={{ color: DIM }}>
                  1 {currency.code} ≈ ${currency.usdtRate.toFixed(4)} USDT
                </div>
              </div>
            </div>
            <span className="text-xs" style={{ color: DIM }}>{pickerOpen ? "▲" : "▼"}</span>
          </button>

          {pickerOpen && (
            <div className="mt-2 rounded-xl overflow-hidden" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
              {CURRENCIES.map(c => (
                <button
                  key={c.code}
                  onClick={() => { setCurrency(c); setPickerOpen(false); }}
                  className="w-full px-4 py-3 flex items-center justify-between text-left transition-colors"
                  style={{
                    borderTop: c.code === CURRENCIES[0].code ? "none" : `1px solid ${BORDER}`,
                    background: c.code === currency.code ? `${PRIMARY}15` : "transparent",
                  }}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xl">{c.flag}</span>
                    <div>
                      <div className="text-sm font-bold">{c.code}</div>
                      <div className="text-[10px]" style={{ color: DIM }}>{c.name}</div>
                    </div>
                  </div>
                  <div className="text-[10px]" style={{ color: DIM }}>
                    min {c.symbol}{c.min}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Amount input */}
        <div>
          <label className="text-xs font-bold uppercase tracking-wider mb-2 block" style={{ color: DIM }}>
            Amount
          </label>
          <div className="rounded-xl px-4 py-4 flex items-center gap-3" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
            <span className="text-2xl font-black" style={{ color: PRIMARY, fontFamily: "Space Mono, monospace" }}>
              {currency.symbol}
            </span>
            <input
              type="number"
              inputMode="decimal"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              min={currency.min}
              max={currency.max}
              className="flex-1 bg-transparent text-2xl font-black outline-none"
              style={{ color: TEXT, fontFamily: "Space Mono, monospace" }}
            />
          </div>
          <div className="grid grid-cols-4 gap-2 mt-2">
            {currency.presets.map(p => (
              <button
                key={p}
                onClick={() => setAmount(String(p))}
                className="rounded-lg py-2 text-xs font-bold transition-colors"
                style={{
                  background: amountNum === p ? `${PRIMARY}22` : SURFACE,
                  border: `1px solid ${amountNum === p ? PRIMARY : BORDER}`,
                  color: amountNum === p ? PRIMARY : TEXT,
                }}
              >
                {currency.symbol}{p.toLocaleString()}
              </button>
            ))}
          </div>
          <div className="text-[11px] mt-2" style={{ color: DIM }}>
            Min {currency.symbol}{currency.min} · Max {currency.symbol}{currency.max.toLocaleString()}
          </div>
        </div>

        {/* Conversion preview */}
        <div className="rounded-xl p-4" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
          <div className="flex items-center justify-between text-xs" style={{ color: DIM }}>
            <span>You pay</span>
            <span>You receive</span>
          </div>
          <div className="flex items-center justify-between mt-1">
            <div className="text-xl font-extrabold" style={{ fontFamily: "Space Mono, monospace" }}>
              {currency.symbol}{amountNum.toLocaleString()}
            </div>
            <div className="text-xl font-extrabold" style={{ color: GOLD, fontFamily: "Space Mono, monospace" }}>
              ${usdtAmount.toFixed(2)}
            </div>
          </div>
          <div className="text-[10px] mt-1 text-right" style={{ color: DIM }}>
            credited as USDT
          </div>
        </div>

        {/* Quick Pay — Google Pay / PhonePe / Paytm (authentic Razorpay rail) */}
        <div>
          <label className="text-xs font-bold uppercase tracking-wider mb-2 block" style={{ color: DIM }}>
            Quick Pay · UPI
          </label>
          <div className="grid grid-cols-3 gap-2">
            <button
              onClick={() => handlePay("upi")}
              disabled={loading || amountNum < currency.min}
              className="rounded-xl py-3 px-2 flex flex-col items-center gap-1.5 transition-opacity disabled:opacity-40"
              style={{ background: "#ffffff", border: "1px solid #e5e7eb" }}
            >
              <img src="https://upload.wikimedia.org/wikipedia/commons/f/f2/Google_Pay_Logo.svg" alt="Google Pay" className="h-5" />
              <span className="text-[10px] font-bold" style={{ color: "#3c4043" }}>Google Pay</span>
            </button>
            <button
              onClick={() => handlePay("upi")}
              disabled={loading || amountNum < currency.min}
              className="rounded-xl py-3 px-2 flex flex-col items-center gap-1.5 transition-opacity disabled:opacity-40"
              style={{ background: "#5f259f", border: "1px solid #4a1d7d" }}
            >
              <img src="https://upload.wikimedia.org/wikipedia/commons/7/71/PhonePe_Logo.svg" alt="PhonePe" className="h-5" />
              <span className="text-[10px] font-bold tracking-wide" style={{ color: "#fff" }}>PhonePe</span>
            </button>
            <button
              onClick={() => handlePay("wallet")}
              disabled={loading || amountNum < currency.min}
              className="rounded-xl py-3 px-2 flex flex-col items-center gap-1.5 transition-opacity disabled:opacity-40"
              style={{ background: "#ffffff", border: "1px solid #e5e7eb" }}
            >
              <img src="https://upload.wikimedia.org/wikipedia/commons/2/24/Paytm_Logo_%28standalone%29.svg" alt="Paytm" className="h-5" />
              <span className="text-[10px] font-bold" style={{ color: "#002970" }}>Paytm</span>
            </button>
          </div>

          {/* Accepted methods strip */}
          <div className="mt-3 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2"
            style={{ background: "#ffffff", border: "1px solid #e5e7eb" }}>
            <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "#6b7280" }}>We accept</span>
            <div className="flex items-center gap-2.5">
              <img src="https://upload.wikimedia.org/wikipedia/commons/0/04/Visa.svg" alt="Visa" className="h-3.5" />
              <img src="https://upload.wikimedia.org/wikipedia/commons/2/2a/Mastercard-logo.svg" alt="Mastercard" className="h-5" />
              <img src="https://upload.wikimedia.org/wikipedia/commons/2/24/RuPay.svg" alt="RuPay" className="h-3" />
              <img src="https://upload.wikimedia.org/wikipedia/commons/e/e1/UPI-Logo-vector.svg" alt="UPI" className="h-4" />
            </div>
          </div>
        </div>

        {/* Pay button */}
        <button
          onClick={() => handlePay()}
          disabled={loading || amountNum < currency.min || amountNum > currency.max}
          className="w-full rounded-xl py-4 font-extrabold text-base flex items-center justify-center gap-2 transition-opacity disabled:opacity-50"
          style={{
            background: `linear-gradient(135deg, ${PRIMARY}, #3dd9a6)`,
            color: "#0a0a0a",
            boxShadow: `0 8px 30px ${PRIMARY}55`,
            fontFamily: "Syne, sans-serif",
          }}
        >
          {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <>
            Pay {currency.symbol}{amountNum.toLocaleString()}
          </>}
        </button>

        {/* Trust — Powered by Razorpay */}
        <div className="flex flex-col items-center gap-2 pt-2">
          <div className="flex items-center gap-2 text-[11px]" style={{ color: DIM }}>
            <ShieldCheck className="h-3.5 w-3.5" style={{ color: MINT }} />
            PCI-DSS Level 1 · 256-bit SSL · 3D Secure
          </div>
          <div className="flex items-center gap-1.5 text-[10px]" style={{ color: DIM }}>
            <span>Powered by</span>
            <img src="https://razorpay.com/assets/razorpay-logo-white.svg" alt="Razorpay" className="h-3 opacity-80" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DtxCheckoutPage() {
  return (
    <DtxAuthShell>
      <CheckoutInner />
    </DtxAuthShell>
  );
}
