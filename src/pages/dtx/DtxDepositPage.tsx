import { useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft, Copy, Loader2, ShieldCheck, Zap, Gift, AlertTriangle,
  Bitcoin, Wallet, Lock, Sparkles, ShieldOff, Wifi, RefreshCw, ExternalLink,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
// ConnectWalletButton removed — DreamX uses TRC20 address copy flow only.
import { logPaymentError, friendlyPaymentMessage, type PaymentChannel } from "@/lib/paymentErrors";
import { PayPalDeposit } from "@/components/PayPalDeposit";
import { StripeExpressCheckout } from "@/components/dtx/StripeExpressCheckout";
import { Confetti } from "@/components/dtx/Confetti";
import DtxButton from "@/components/ui/DtxButton";

const QRCodeSVG = lazy(async () => {
  const m = await import("qrcode.react");
  return { default: m.QRCodeSVG as unknown as React.ComponentType<any> };
});

// ===== UONO purple-black + orange theme =====
const BG = "#04100B";              // deep purple-black
const BG2 = "#070310";             // darker canvas
const SURFACE = "#0B1F17";         // card surface
const SURFACE2 = "#1f1338";        // elevated surface
const BORDER = "rgba(255,107,53,0.2)";
const NEON = "#3dd9a6";            // orange primary accent
const PURPLE = "#3dd9a6";
const GOLD = "#ffcc00";            // gold highlights / CTA
const GREEN = "#3dd9a6";           // alias kept; remapped to orange
const TEXT = "#ffffff";
const DIM = "#a99cc7";             // muted lavender

const card: React.CSSProperties = {
  background: `linear-gradient(180deg, ${SURFACE} 0%, ${BG2} 100%)`,
  border: `1px solid ${BORDER}`,
};

type Tab = "applepay" | "googlepay" | "paypal" | "card" | "upi" | "crypto" | "bank";
// BTC hidden — no hot wallet configured yet
type Chain = "USDT_TRC20" | "USDT_ERC20" | "ETH";

// ===== Device detection =====
const UA = typeof navigator !== "undefined" ? navigator.userAgent : "";
const isIOS = /iPad|iPhone|iPod/.test(UA);
const isAndroid = /Android/.test(UA);
const isChrome = /Chrome/.test(UA) && !/Edg|OPR/.test(UA);
const isSafari = /Safari/.test(UA) && !isChrome;
const showApplePay = isIOS && isSafari;
const showGooglePay = isAndroid || isChrome;

const ALL_TABS: { id: Tab; label: string; icon: string; visible: boolean }[] = [
  { id: "applepay",   label: "Apple Pay",  icon: "🍎", visible: showApplePay },
  { id: "googlepay",  label: "Google Pay", icon: "🤖", visible: showGooglePay },
  { id: "upi",        label: "UPI / Card", icon: "⚡", visible: true },
  { id: "paypal",     label: "PayPal",     icon: "🅿️", visible: true },
  { id: "card",       label: "Card",       icon: "💳", visible: true },
  { id: "crypto",     label: "Crypto",     icon: "🪙", visible: true },
  { id: "bank",       label: "NetBanking", icon: "🏦", visible: true },
];

const VISIBLE_TABS = ALL_TABS.filter(t => t.visible);

const DEFAULT_TAB: Tab = showApplePay ? "applepay" : showGooglePay ? "googlepay" : "paypal";

const PAYPAL_PRESETS = [5, 10, 25, 50, 100];

const CRYPTO_META: Record<Chain, { label: string; standard: string; coin: string; min: string; chainKey: "ETH" | "BSC" | "TRON" }> = {
  USDT_TRC20: { label: "Tether USD", standard: "TRC-20", coin: "USDT", min: "10 USDT", chainKey: "TRON" },
  USDT_ERC20: { label: "Tether USD", standard: "ERC-20", coin: "USDT", min: "10 USDT", chainKey: "ETH" },
  ETH:        { label: "Ethereum", standard: "ERC-20", coin: "ETH", min: "0.005 ETH", chainKey: "ETH" },
};

export default function DtxDepositPage() {
  const navigate = useNavigate();

  // Read ?method= & ?chain= so the dashboard's quick-deposit chips land on the right tab
  const initialFromUrl = (() => {
    if (typeof window === "undefined") return { tab: DEFAULT_TAB, chain: "USDT_TRC20" as Chain };
    const sp = new URLSearchParams(window.location.search);
    const m = sp.get("method") as Tab | null;
    const c = sp.get("chain") as Chain | null;
    const validTabs: Tab[] = VISIBLE_TABS.map(t => t.id);
    const validChains: Chain[] = ["USDT_TRC20","USDT_ERC20","ETH"];
    return {
      tab: m && validTabs.includes(m) ? m : DEFAULT_TAB,
      chain: c && validChains.includes(c) ? c : ("USDT_TRC20" as Chain),
    };
  })();

  const [tab, setTab] = useState<Tab>(initialFromUrl.tab);
  const [usdAmount, setUsdAmount] = useState("25");

  // Crypto
  const [chain, setChain] = useState<Chain>(initialFromUrl.chain);
  const [addresses, setAddresses] = useState<Record<string, string>>({});
  const [cryptoLoading, setCryptoLoading] = useState(false);
  const [cryptoErr, setCryptoErr] = useState<string | null>(null);

  useEffect(() => {
    if (tab !== "crypto") return;
    let cancelled = false;
    (async () => {
      setCryptoLoading(true); setCryptoErr(null);
      try {
        const { data: rows } = await supabase
          .from("user_deposit_addresses")
          .select("chain,address");
        const cached: Record<string, string> = {};
        (rows ?? []).forEach((r: any) => { cached[r.chain] = r.address; });
        const needed = ["ETH", "BSC", "TRON", "BTC"];
        if (needed.every((c) => cached[c])) {
          if (!cancelled) setAddresses(cached);
        } else {
          if (!cancelled && Object.keys(cached).length) setAddresses(cached);
          const { data, error } = await supabase.functions.invoke("derive-user-wallet", { body: {} });
          if (error) throw error;
          if (!cancelled && data?.addresses) setAddresses({ ...cached, ...data.addresses });
          else if (data?.error) throw new Error(data.error);
        }
      } catch (e: any) {
        if (!cancelled) setCryptoErr(e?.message || "Failed to load addresses");
      } finally {
        if (!cancelled) setCryptoLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [tab]);

  const cryptoAddress = addresses[CRYPTO_META[chain].chainKey] ?? "";
  const truncated = useMemo(() => {
    if (!cryptoAddress) return "";
    if (cryptoAddress.length <= 24) return cryptoAddress;
    return `${cryptoAddress.slice(0, 14)}…${cryptoAddress.slice(-8)}`;
  }, [cryptoAddress]);

  const copyAddress = async () => {
    if (!cryptoAddress) return;
    try { await navigator.clipboard.writeText(cryptoAddress); toast.success("Address copied"); }
    catch { toast.error("Copy failed"); }
  };

  const proceed = () => {
    if (tab !== "crypto") return;
    if (!cryptoAddress) { toast.error("No address available yet"); return; }
    copyAddress();
  };

  const [checkingDeposit, setCheckingDeposit] = useState(false);
  const checkDeposit = async () => {
    if (checkingDeposit) return;
    setCheckingDeposit(true);
    const toastId = toast.loading("Scanning blockchain for deposits…");
    try {
      const { data, error } = await supabase.functions.invoke("scan-user-deposits", { body: {} });
      if (error) throw error;
      const credited = Number(data?.totalCredited ?? 0);
      if (credited > 0) {
        toast.success(`Found ${credited} new deposit${credited > 1 ? "s" : ""}! Balance updated.`, { id: toastId });
      } else {
        toast.success("No new confirmed deposits yet. Try again in a few minutes.", { id: toastId });
      }
    } catch (e: any) {
      const msg = e?.message?.includes("Too many") ? "Too many scans. Wait a few minutes." : (e?.message || "Scan failed");
      toast.error(msg, { id: toastId });
    } finally {
      setCheckingDeposit(false);
    }
  };


  return (
    <div className="min-h-screen relative overflow-hidden" style={{
      background: `radial-gradient(ellipse at top, ${BG2} 0%, ${BG} 60%)`,
      color: TEXT,
      fontFamily: "var(--uono-font, 'DM Sans', system-ui, sans-serif)",
    }}>
      {/* Ambient glow */}
      <div className="pointer-events-none fixed inset-0 z-0" style={{
        backgroundImage:
          `radial-gradient(circle at 15% 8%, ${NEON}22 0%, transparent 40%), radial-gradient(circle at 85% 85%, ${PURPLE}33 0%, transparent 50%), radial-gradient(circle at 50% 100%, ${GOLD}11 0%, transparent 40%)`,
      }} />

      <div className="relative z-10 mx-auto" style={{ maxWidth: 480 }}>
        {/* Sticky header */}
        <div className="sticky top-0 z-30 flex items-center gap-3 px-4 py-3 backdrop-blur-xl"
          style={{ background: `${BG}d9`, borderBottom: `1px solid ${BORDER}` }}>
          <button onClick={() => navigate(-1)}
            className="flex h-9 w-9 items-center justify-center rounded-full transition-transform active:scale-90"
            style={{ background: SURFACE, border: `1px solid ${BORDER}` }}
            aria-label="Back">
            <ArrowLeft className="h-4 w-4" style={{ color: NEON }} />
          </button>
          <div className="flex-1">
            <div className="text-[9px] tracking-[3px] font-bold" style={{ color: DIM }}>SECURE CHECKOUT</div>
            <h1 className="text-base font-extrabold tracking-wider"
              style={{
                background: `linear-gradient(135deg, ${NEON}, ${GOLD})`,
                WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
              }}>DEPOSIT</h1>
          </div>
        </div>

        <main className="px-4 pt-4 pb-28 space-y-4">
          <FirstDepositInfoBanner />
          <button
            onClick={() => (window.location.href = "/dtx/coin-packs")}
            className="w-full flex items-center justify-between rounded-2xl px-4 py-3 text-left transition-transform active:scale-[0.98]"
            style={{
              background: `linear-gradient(135deg, ${NEON}26 0%, ${SURFACE} 70%)`,
              border: `1px solid ${NEON}55`,
            }}
          >
            <div>
              <div className="text-xs font-bold uppercase tracking-wider" style={{ color: NEON }}>Fastest · Instant credit</div>
              <div className="text-sm font-extrabold">Deposit with Card / Apple Pay / Google Pay</div>
            </div>
            <span className="px-3 py-1.5 rounded-lg text-xs font-black" style={{ background: NEON, color: "#000" }}>
              Coin Packs →
            </span>
          </button>
          {/* HERO */}
          <div className="relative overflow-hidden rounded-3xl p-5"
            style={{
              background: `linear-gradient(135deg, ${SURFACE} 0%, ${SURFACE2} 100%)`,
              border: `1px solid ${NEON}33`,
              boxShadow: `0 10px 30px rgba(0,0,0,0.5), inset 0 1px 0 ${NEON}1a`,
            }}>
            <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full opacity-20"
              style={{ background: `radial-gradient(circle, ${NEON}, transparent 70%)` }} />
            <div className="absolute -left-12 -bottom-12 h-36 w-36 rounded-full opacity-10"
              style={{ background: `radial-gradient(circle, ${GOLD}, transparent 70%)` }} />
            <div className="relative flex items-start justify-between gap-3">
              <div>
                <div className="mt-1 text-3xl font-black leading-tight tracking-tight" style={{ color: NEON, textShadow: `0 0 18px ${NEON}55` }}>
                  ADD FUNDS
                </div>
                <div className="mt-1 text-[12px] font-semibold" style={{ color: DIM }}>Instant credit · Bank-grade security</div>
              </div>
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl shrink-0"
                style={{ background: `${NEON}14`, border: `1px solid ${NEON}44` }}>
                <Lock className="h-6 w-6" style={{ color: NEON }} />
              </div>
            </div>
          </div>


          {/* Bonus banner */}
          <div className="flex items-center gap-3 rounded-2xl px-4 py-3"
            style={{
              background: `linear-gradient(90deg, ${GOLD}22, ${NEON}22)`,
              border: `1px solid ${GOLD}55`,
              boxShadow: `0 0 20px ${GOLD}22`,
            }}>
            <Gift className="h-5 w-5 shrink-0" style={{ color: GOLD }} />
            <div className="flex-1">
              <div className="text-[12px] font-extrabold" style={{ color: GOLD }}>100% BONUS ON FIRST DEPOSIT</div>
              <div className="text-[10px]" style={{ color: DIM }}>Up to ₹10,000 — auto-credited after payment</div>
            </div>
            <Sparkles className="h-4 w-4" style={{ color: NEON }} />
          </div>

          {/* Method tabs */}
          <div className="-mx-4 px-4 overflow-x-auto no-scrollbar">
            <div className="flex gap-2 min-w-max">
              {VISIBLE_TABS.map(({ id, label, icon }) => {
                const active = tab === id;
                return (
                  <button key={id} onClick={() => setTab(id)}
                    className="flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-extrabold tracking-wide transition-all active:scale-95"
                    style={active
                      ? { background: `linear-gradient(135deg, ${NEON}, ${GOLD})`, color: "#000", border: "1px solid transparent", boxShadow: `0 0 18px ${NEON}88` }
                      : { background: "rgba(255,255,255,0.05)", color: "#8888aa", border: `1px solid rgba(255,107,53,0.2)` }}
                  >
                    <span className="text-[14px] leading-none">{icon}</span>
                    {label.toUpperCase()}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Native Apple Pay / Google Pay via Stripe — no PayPal login, Face ID/fingerprint only */}
          {(tab === "applepay" || tab === "googlepay") && (
            <StripeExpressSection
              usdAmount={usdAmount}
              setUsdAmount={setUsdAmount}
              method={tab}
              onSwitchToCrypto={() => setTab("crypto")}
            />
          )}

          {/* PayPal / Card still go through PayPal SDK */}
          {(tab === "paypal" || tab === "card") && (
            <PayPalSection
              usdAmount={usdAmount}
              setUsdAmount={setUsdAmount}
              onSwitchToCrypto={() => setTab("crypto")}
              only={tab === "paypal" ? "paypal" : "card"}
            />
          )}
          {tab === "bank" && <CCAvenueSection />}

          {/* UPI / Cards via Razorpay */}
          {tab === "upi" && <UpiSection />}

          {/* NetBanking via CCAvenue */}
          {tab === "bank" && <CCAvenueSection />}




          {/* Crypto */}
          {tab === "crypto" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(CRYPTO_META) as Chain[]).map((c) => {
                  const m = CRYPTO_META[c];
                  const active = chain === c;
                  const hasAddr = !!addresses[m.chainKey];
                  return (
                    <button key={c} onClick={() => setChain(c)}
                      className="rounded-xl px-3 py-2.5 text-left transition-all active:scale-95 relative"
                      style={active
                        ? { background: `${NEON}1a`, border: `1px solid ${NEON}`, boxShadow: `0 0 12px ${NEON}55` }
                        : { background: SURFACE, border: `1px solid ${BORDER}` }}>
                      <div className="flex items-center justify-between">
                        <div className="text-base font-black tracking-tight" style={{ color: active ? NEON : TEXT }}>
                          {m.coin}
                        </div>
                        <span className="text-[8.5px] font-extrabold px-1.5 py-0.5 rounded"
                          style={{ background: active ? `${NEON}33` : BG, color: active ? NEON : DIM, border: `1px solid ${active ? NEON : BORDER}` }}>
                          {m.standard}
                        </span>
                      </div>
                      <div className="text-[10px] mt-0.5" style={{ color: DIM }}>
                        {m.label} · {hasAddr ? "Ready" : (cryptoLoading ? "…" : "—")}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-2xl p-4 space-y-3" style={card}>
                <div className="flex justify-center">
                  <div className="rounded-2xl p-3 bg-white">
                    {cryptoAddress ? (
                      <Suspense fallback={<div className="h-[180px] w-[180px] flex items-center justify-center" style={{ color: DIM }}><Loader2 className="h-6 w-6 animate-spin" /></div>}>
                        <QRCodeSVG value={cryptoAddress} size={180} level="M" bgColor="#ffffff" fgColor={BG} />
                      </Suspense>
                    ) : (
                      <div className="h-[180px] w-[180px] flex items-center justify-center" style={{ color: DIM }}>
                        {cryptoLoading ? <Loader2 className="h-6 w-6 animate-spin" style={{ color: NEON }} /> : "—"}
                      </div>
                    )}
                  </div>
                </div>
                <div className="text-center text-[10px] tracking-[2px] font-bold" style={{ color: DIM }}>
                  SCAN OR COPY ADDRESS
                </div>
                <div className="flex items-center gap-2 rounded-xl px-3 py-2.5"
                  style={{ background: BG, border: `1px solid ${BORDER}` }}>
                  <code className="flex-1 text-xs font-mono truncate" style={{ color: GREEN }}>
                    {truncated || (cryptoLoading ? "Generating…" : "—")}
                  </code>
                  <button onClick={copyAddress} disabled={!cryptoAddress}
                    className="flex items-center gap-1 text-[11px] font-extrabold disabled:opacity-40"
                    style={{ color: GOLD }}>
                    <Copy className="h-3.5 w-3.5" /> COPY
                  </button>
                </div>
                <div className="flex items-center gap-2 text-[10.5px]" style={{ color: GOLD }}>
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Send only {CRYPTO_META[chain].coin} on {CRYPTO_META[chain].standard}. Min {CRYPTO_META[chain].min}.
                </div>
                {cryptoErr && (
                  <div className="text-[11px] rounded-lg p-2"
                    style={{ background: "#ff686822", color: "#ff8a8a", border: "1px solid #ff686855" }}>
                    {cryptoErr}
                  </div>
                )}
              </div>

              <DtxButton
                variant="primary"
                size="lg"
                fullWidth
                onClick={proceed}
                disabled={!cryptoAddress}
                leftIcon={<Copy className="h-4 w-4" />}
              >
                Copy deposit address
              </DtxButton>

              <DtxButton
                variant="secondary"
                size="md"
                fullWidth
                onClick={checkDeposit}
                disabled={checkingDeposit || !cryptoAddress}
                loading={checkingDeposit}
                leftIcon={!checkingDeposit ? <RefreshCw className="h-3.5 w-3.5" /> : undefined}
              >
                {checkingDeposit ? "Scanning blockchain…" : "I've sent — check for my deposit"}
              </DtxButton>
              <div className="text-center text-[10px]" style={{ color: DIM }}>
                Deposits auto-credit within 2–5 min. Tap above to check now.
              </div>
            </div>
          )}

          {/* Trust badges */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            <Trust Icon={ShieldCheck} label="SSL Secure" color={GREEN} />
            <Trust Icon={Zap} label="Instant Credit" color={GOLD} />
            <Trust Icon={Gift} label="Bonus Inside" color={NEON} />
          </div>

          <p className="text-center text-[10px]" style={{ color: DIM }}>
            By proceeding you agree to our Terms · Payments processed by licensed gateways.
          </p>
        </main>
      </div>

      <style>{`
        .no-scrollbar::-webkit-scrollbar{display:none}
        .no-scrollbar{scrollbar-width:none}
        @keyframes shine { 0% { transform: translateX(-100%); } 60%, 100% { transform: translateX(100%); } }
      `}</style>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-[9.5px] tracking-[2px] font-bold" style={{ color: DIM }}>{label.toUpperCase()}</div>
      <div className="rounded-xl px-3 py-2.5" style={{ background: BG, border: `1px solid ${BORDER}` }}>
        {children}
      </div>
    </div>
  );
}

function Trust({ Icon, label, color }: { Icon: any; label: string; color: string }) {
  return (
    <div className="flex items-center gap-1.5 rounded-lg px-2 py-2 justify-center"
      style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
      <Icon className="h-3.5 w-3.5" style={{ color }} />
      <span className="text-[10px] font-bold" style={{ color: TEXT }}>{label}</span>
    </div>
  );
}

/* =============== PAYPAL SECTION (Hosted Fields + Apple Pay + Google Pay + PayPal) =============== */
const PAYPAL_MIN = 1;
const PAYPAL_MAX = 10000;

type Ccy = "USD" | "GBP" | "EUR" | "INR";
const CCY_META: Record<Ccy, { symbol: string; flag: string; fx: number }> = {
  USD: { symbol: "$",  flag: "🇺🇸", fx: 1 },
  GBP: { symbol: "£",  flag: "🇬🇧", fx: 1.25 },
  EUR: { symbol: "€",  flag: "🇪🇺", fx: 1.07 },
  INR: { symbol: "₹",  flag: "🇮🇳", fx: 0.10 },
};

function StripeExpressSection({
  usdAmount, setUsdAmount, method, onSwitchToCrypto,
}: {
  usdAmount: string;
  setUsdAmount: (v: string) => void;
  method: "applepay" | "googlepay";
  onSwitchToCrypto: () => void;
}) {
  const [success, setSuccess] = useState<{ credited: number } | null>(null);
  const amtNum = Number(usdAmount);
  const amtValid = Number.isFinite(amtNum) && amtNum >= 1 && amtNum <= 10000;
  const label = method === "applepay" ? "Apple Pay" : "Google Pay";
  const icon = method === "applepay" ? "🍎" : "🤖";

  if (success) {
    return (
      <div className="rounded-2xl p-5 space-y-3" style={{ ...card, textAlign: "center" }}>
        <Confetti />
        <div style={{ fontSize: 32 }}>✅</div>
        <div className="text-lg font-black" style={{ color: NEON }}>Deposit credited!</div>
        <div className="text-sm" style={{ color: DIM }}>
          ${success.credited.toFixed(2)} added via {label}
        </div>
        <DtxButton
          variant="primary"
          size="md"
          fullWidth
          onClick={() => { setSuccess(null); setUsdAmount(""); }}
        >
          Deposit more
        </DtxButton>
      </div>
    );
  }

  return (
    <div className="rounded-2xl p-4 space-y-4" style={card}>
      <div className="flex items-center justify-between">
        <div className="text-[10px] tracking-[2px] font-bold" style={{ color: DIM }}>
          {icon} NATIVE {label.toUpperCase()}
        </div>
        <div className="text-[9px] font-extrabold px-2 py-0.5 rounded"
          style={{ background: `${NEON}1a`, color: NEON, border: `1px solid ${NEON}55` }}>
          FACE ID / FINGERPRINT
        </div>
      </div>

      <div>
        <label className="text-[10px] tracking-[2px] font-bold block mb-1.5" style={{ color: DIM }}>
          AMOUNT (USD)
        </label>
        <div className="flex items-center gap-2 rounded-xl px-3 py-2.5"
          style={{ background: BG, border: `1px solid ${BORDER}` }}>
          <span style={{ color: DIM }}>$</span>
          <input
            inputMode="decimal"
            placeholder="25.00"
            value={usdAmount}
            onChange={(e) => setUsdAmount(e.target.value.replace(/[^0-9.]/g, ""))}
            className="flex-1 bg-transparent outline-none text-base font-bold"
            style={{ color: TEXT }}
          />
        </div>
        <div className="flex gap-1.5 mt-2 flex-wrap">
          {PAYPAL_PRESETS.map((p) => (
            <button key={p} onClick={() => setUsdAmount(String(p))}
              className="rounded-full px-3 py-1 text-[11px] font-bold active:scale-95"
              style={{ background: SURFACE2, border: `1px solid ${BORDER}`, color: TEXT }}>
              ${p}
            </button>
          ))}
        </div>
      </div>

      {amtValid ? (
        <StripeExpressCheckout
          amount={amtNum}
          method={method}
          onSuccess={(amount) => setSuccess({ credited: amount })}
        />
      ) : (
        <div style={{
          background: "rgba(255,107,53,0.06)",
          border: "1px dashed rgba(255,107,53,0.35)",
          borderRadius: 12,
          padding: 14,
          color: DIM,
          fontSize: 12,
          textAlign: "center",
        }}>
          Enter an amount between $1 and $10,000 to load the native {label} button.
        </div>
      )}

      <DtxButton
        variant="ghost"
        size="sm"
        fullWidth
        onClick={onSwitchToCrypto}
      >
        Prefer crypto? Switch to USDT →
      </DtxButton>
    </div>
  );
}

function PayPalSection({ usdAmount, setUsdAmount, onSwitchToCrypto, only }: { usdAmount: string; setUsdAmount: (v: string) => void; onSwitchToCrypto: () => void; only?: "paypal" | "applepay" | "googlepay" | "card" }) {
  const [currency, setCurrency] = useState<Ccy>("USD");
  const [sdkReady, setSdkReady] = useState(false);
  const [sdkErr, setSdkErr] = useState<string | null>(null);
  const [clientToken, setClientToken] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [success, setSuccess] = useState<{ credited: number; orderId: string } | null>(null);
  const [payError, setPayError] = useState<{ channel: PaymentChannel; message: string } | null>(null);
  const reportPayError = (channel: PaymentChannel, error: any) => {
    setPayError({ channel, message: friendlyPaymentMessage(channel, error) });
  };
  const clearPayError = () => setPayError(null);
  const paypalBtnRef = useRef<HTMLDivElement>(null);
  const cardBtnRef = useRef<HTMLDivElement>(null);
  const amountRef = useRef(usdAmount);
  const currencyRef = useRef<Ccy>(currency);
  amountRef.current = usdAmount;
  currencyRef.current = currency;

  const amtNum = Number(usdAmount);
  const amtValid = Number.isFinite(amtNum) && amtNum >= PAYPAL_MIN && amtNum <= PAYPAL_MAX;
  const amtError = !usdAmount
    ? null
    : !Number.isFinite(amtNum)
    ? "Enter a valid number"
    : amtNum < PAYPAL_MIN
    ? `Minimum is ${CCY_META[currency].symbol}${PAYPAL_MIN}`
    : amtNum > PAYPAL_MAX
    ? `Maximum is ${CCY_META[currency].symbol}${PAYPAL_MAX.toLocaleString()}`
    : null;

  // ---- Load PayPal config + SDK (reloads on currency change since URL param differs) ----
  useEffect(() => {
    let cancelled = false;
    let timeoutId: number | undefined;
    setSdkReady(false);
    setSdkErr(null);

    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke("get-paypal-client-token", { body: {} });
        if (error) throw error;
        const clientId = data?.clientId;
        const token = data?.clientToken as string | null;
        if (!clientId) throw new Error("PayPal client ID not configured");
        if (cancelled) return;
        setClientToken(token);

        // Remove any previous SDK (different currency must reload)
        document.querySelectorAll('script[data-paypal-sdk="1"]').forEach((n) => n.remove());
        (window as any).paypal = undefined;

        const components = "buttons,hosted-fields,applepay,googlepay,funding-eligibility";
        const sdkUrl = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&currency=${currency}&intent=capture&components=${components}&enable-funding=venmo,card&disable-funding=paylater`;

        const diagnose = async () => {
          try {
            const probe = await fetch(sdkUrl, { mode: "cors" });
            const text = await probe.text();
            if (probe.status === 400 && /client-id not recognized/i.test(text)) {
              setSdkErr("PayPal rejected the client ID — please rotate PAYPAL_CLIENT_ID.");
              return;
            }
            if (!probe.ok) { setSdkErr(`PayPal SDK error (HTTP ${probe.status}). ${text.slice(0,140)}`); return; }
          } catch { /* fetch blocked */ }
          setSdkErr("Failed to load PayPal SDK (network or ad-blocker)");
        };

        const s = document.createElement("script");
        s.src = sdkUrl;
        s.dataset.paypalSdk = "1";
        s.async = true;
        if (token) s.setAttribute("data-client-token", token);
        s.onload = () => { if (!cancelled) (window as any).paypal?.Buttons ? setSdkReady(true) : diagnose(); };
        s.onerror = () => !cancelled && diagnose();
        document.body.appendChild(s);

        // Also ensure Google Pay JS is present for the GPay button
        if (!document.querySelector('script[data-gpay-sdk="1"]')) {
          const gs = document.createElement("script");
          gs.src = "https://pay.google.com/gp/p/js/pay.js";
          gs.async = true;
          gs.dataset.gpaySdk = "1";
          document.body.appendChild(gs);
        }

        timeoutId = window.setTimeout(() => {
          if (!cancelled && !(window as any).paypal?.Buttons) diagnose();
        }, 15000);
      } catch (e: any) {
        if (!cancelled) setSdkErr(e?.message || "PayPal unavailable");
      }
    })();
    return () => { cancelled = true; if (timeoutId) window.clearTimeout(timeoutId); };
  }, [currency]);

  // Single-flight guards
  const captureInFlight = useRef(false);
  const createInFlight = useRef(false);

  const createOrder = async (): Promise<string> => {
    const amt = Number(amountRef.current);
    if (!Number.isFinite(amt) || amt < PAYPAL_MIN || amt > PAYPAL_MAX) {
      toast.error(`Amount must be between ${CCY_META[currencyRef.current].symbol}${PAYPAL_MIN} and ${CCY_META[currencyRef.current].symbol}${PAYPAL_MAX.toLocaleString()}`);
      throw new Error("Invalid amount");
    }
    if (createInFlight.current) throw new Error("Order creation already in progress");
    createInFlight.current = true;
    setProcessing(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-paypal-order", {
        body: { amount: amt, currency: currencyRef.current },
      });
      if (error || !data?.orderId) {
        const msg = data?.error || error?.message || "Could not create PayPal order";
        toast.error(msg); throw new Error(msg);
      }
      return data.orderId as string;
    } finally {
      createInFlight.current = false;
      setProcessing(false);
    }
  };

  const captureOrder = async (orderID: string) => {
    if (captureInFlight.current) return;
    captureInFlight.current = true;
    setProcessing(true);
    try {
      const { data, error } = await supabase.functions.invoke("capture-paypal-order", { body: { orderId: orderID } });
      if (error || !data?.ok) {
        toast.error(data?.error || error?.message || "Payment capture failed");
        return;
      }
      setSuccess({ credited: Number(data.credited) || 0, orderId: orderID });
      if (data.already_credited) toast.message(`Order already credited: $${data.credited}`);
      else toast.success(`Deposited $${data.credited} to your wallet`);
    } finally {
      captureInFlight.current = false;
      setProcessing(false);
    }
  };

  // ---- Render PayPal button (account login) ----
  useEffect(() => {
    if (!sdkReady || success) return;
    const paypal = (window as any).paypal;
    if (!paypal?.Buttons || !paypalBtnRef.current) return;
    paypalBtnRef.current.innerHTML = "";
    const inst = paypal.Buttons({
      fundingSource: paypal.FUNDING.PAYPAL,
      style: { layout: "horizontal", color: "blue", shape: "pill", label: "paypal", height: 46, tagline: false },
      createOrder,
      onApprove: (d: any) => captureOrder(d.orderID),
      onCancel: () => { toast.message("Payment cancelled"); setProcessing(false); },
      onError: (err: any) => { console.error("[paypal]", err); toast.error("PayPal error — please retry"); setProcessing(false); },
      onClick: (_d: any, actions: any) => amtValid ? actions.resolve() : (toast.error(`Enter a valid amount`), actions.reject()),
    });
    if (inst.isEligible()) inst.render(paypalBtnRef.current).catch(() => {});
    else paypalBtnRef.current.innerHTML = '<div class="text-xs text-center py-3 opacity-60">PayPal not available</div>';

    // Also render a guest "Debit or Credit Card" button (works without Advanced Card Processing approval).
    let cardInst: any = null;
    if (cardBtnRef.current) {
      cardBtnRef.current.innerHTML = "";
      try {
        cardInst = paypal.Buttons({
          fundingSource: paypal.FUNDING.CARD,
          style: { layout: "horizontal", color: "black", shape: "pill", label: "pay", height: 46, tagline: false },
          createOrder,
          onApprove: (d: any) => captureOrder(d.orderID),
          onCancel: () => { toast.message("Payment cancelled"); setProcessing(false); },
          onError: (err: any) => { console.error("[card]", err); toast.error("Card payment error — please retry"); setProcessing(false); },
          onClick: (_d: any, actions: any) => amtValid ? actions.resolve() : (toast.error(`Enter a valid amount`), actions.reject()),
        });
        if (cardInst.isEligible()) cardInst.render(cardBtnRef.current).catch(() => {});
        else cardBtnRef.current.innerHTML = '<div class="text-xs text-center py-3 opacity-60">Card payments unavailable in your region</div>';
      } catch (e) { console.warn("[card button]", e); }
    }
    return () => { try { inst.close?.(); } catch {} try { cardInst?.close?.(); } catch {} };
  }, [sdkReady, success, amtValid, currency]);

  if (success) {
    return (
      <div className="space-y-3">
        <Confetti />
        <div className="rounded-2xl p-5 text-center" style={card}>
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full mb-3"
            style={{ background: `${NEON}22`, border: `2px solid ${NEON}` }}>
            <Sparkles className="h-7 w-7" style={{ color: NEON }} />
          </div>
          <div className="text-xs tracking-[2px] font-bold mb-1" style={{ color: DIM }}>DEPOSIT COMPLETE</div>
          <div className="text-3xl font-black tabular-nums mb-1" style={{ color: NEON }}>+${success.credited.toFixed(2)}</div>
          <div className="text-[10px] mb-4" style={{ color: DIM }}>
            Order <span className="font-mono">{success.orderId.slice(0, 8)}…</span> credited to wallet
          </div>
          <DtxButton
            variant="primary"
            size="md"
            fullWidth
            onClick={() => { setSuccess(null); setUsdAmount(""); }}
          >
            Make another deposit
          </DtxButton>
        </div>
      </div>
    );
  }

  const sym = CCY_META[currency].symbol;

  return (
    <div className="space-y-3">
      {/* Currency selector */}
      <div className="rounded-2xl p-3" style={card}>
        <div className="text-[10px] tracking-[2px] font-bold mb-2" style={{ color: DIM }}>CURRENCY</div>
        <div className="grid grid-cols-4 gap-1.5">
          {(Object.keys(CCY_META) as Ccy[]).map((c) => {
            const active = c === currency;
            const m = CCY_META[c];
            return (
              <button key={c} onClick={() => setCurrency(c)}
                className="rounded-lg py-2 text-[11px] font-extrabold transition-all active:scale-95"
                style={active
                  ? { background: `linear-gradient(135deg, ${NEON}, ${PURPLE})`, color: "#021a0a", border: "1px solid transparent", boxShadow: `0 0 14px ${NEON}55` }
                  : { background: BG, color: TEXT, border: `1px solid ${BORDER}` }}>
                <span className="mr-1">{m.flag}</span>{m.symbol} {c}
              </button>
            );
          })}
        </div>
      </div>

      {/* Amount */}
      <div className="rounded-2xl p-4 space-y-3" style={card}>
        <div className="flex items-center justify-between">
          <span className="text-[10px] tracking-[2px] font-bold" style={{ color: DIM }}>AMOUNT ({currency})</span>
          <span className="text-[10px]" style={{ color: DIM }}>≈ ${(amtNum * CCY_META[currency].fx || 0).toFixed(2)} USDT credited</span>
        </div>
        <div className="flex items-center gap-2 rounded-xl px-3 py-3"
          style={{ background: BG, border: `1px solid ${amtError ? "#ff686855" : BORDER}` }}>
          <span className="text-2xl font-black" style={{ color: GOLD }}>{sym}</span>
          <input type="number" inputMode="decimal" value={usdAmount}
            onChange={(e) => setUsdAmount(e.target.value)}
            min={PAYPAL_MIN} max={PAYPAL_MAX}
            className="flex-1 bg-transparent outline-none text-2xl font-black tabular-nums"
            style={{ color: TEXT }} placeholder="25" />
          <span className="text-[10px] font-bold" style={{ color: DIM }}>{currency}</span>
        </div>
        {amtError && (
          <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: "#ff8585" }}>
            <AlertTriangle className="h-3 w-3" /> {amtError}
          </div>
        )}
        <div className="grid grid-cols-5 gap-1.5">
          {PAYPAL_PRESETS.map((p) => {
            const active = Number(usdAmount) === p;
            return (
              <button key={p} onClick={() => setUsdAmount(String(p))}
                className="rounded-lg py-2 text-[11px] font-extrabold tabular-nums transition-all active:scale-95"
                style={active
                  ? { background: `linear-gradient(135deg, ${NEON}, ${PURPLE})`, color: "#fff", border: "1px solid transparent", boxShadow: `0 0 14px ${NEON}77` }
                  : { background: BG, color: TEXT, border: `1px solid ${BORDER}` }}>
                {sym}{p}
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[10px]" style={{ color: DIM }}>
          <span>Min {sym}{PAYPAL_MIN} · Max {sym}{PAYPAL_MAX.toLocaleString()}</span>
          <span className="flex items-center gap-1" style={{ color: NEON }}>
            <ShieldCheck className="h-3 w-3" /> No fees · Instant credit
          </span>
        </div>
      </div>

      {/* Payment methods — PayPal Web SDK v6 */}
      <div className="rounded-2xl p-4 space-y-3 relative" style={card}>
        <div className="flex items-center justify-between">
          <span className="text-[10px] tracking-[2px] font-bold" style={{ color: DIM }}>PAYMENT METHOD</span>
          <span className="text-[9.5px] font-semibold" style={{ color: NEON }}>Auto-detects your device</span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap text-[10px] font-bold" style={{ color: DIM }}>
          <span className="px-2 py-1 rounded-full" style={{ background: BG, border: `1px solid ${BORDER}` }}>🍎 Apple Pay</span>
          <span className="px-2 py-1 rounded-full" style={{ background: BG, border: `1px solid ${BORDER}` }}>🤖 Google Pay</span>
          <span className="px-2 py-1 rounded-full" style={{ background: BG, border: `1px solid ${BORDER}` }}>💳 Card</span>
          <span className="px-2 py-1 rounded-full" style={{ background: BG, border: `1px solid ${BORDER}` }}>🅿️ PayPal</span>
        </div>
        <PayPalDeposit
          amount={amtNum}
          currency={currency}
          disabled={!amtValid}
          only={only}
          onSuccess={(res: any) => {
            const credited = Number(res?.credited) || amtNum;
            setSuccess({ credited, orderId: res?.orderId || res?.captureId || "—" });
            if (res?.already_credited) toast.message(`Order already credited: $${credited}`);
            else toast.success(`Deposited $${credited} to your wallet`);
          }}
          onError={(err: any) => reportPayError("paypal", err)}
        />
        {payError && (
          <PaymentErrorBanner
            channel={payError.channel}
            message={payError.message}
            onDismiss={clearPayError}
            onSwitchToCrypto={onSwitchToCrypto}
          />
        )}
        {processing && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-2xl backdrop-blur-sm"
            style={{ background: "rgba(4,26,10,0.85)", border: `1px solid ${NEON}55` }}>
            <Loader2 className="h-7 w-7 animate-spin" style={{ color: NEON }} />
            <div className="text-xs font-extrabold" style={{ color: TEXT }}>Processing payment…</div>
            <div className="text-[10px]" style={{ color: DIM }}>Do not close this window</div>
          </div>
        )}
      </div>


      <div className="flex items-center justify-center gap-3 text-[10px] py-1" style={{ color: DIM }}>
        <span className="flex items-center gap-1"><ShieldCheck className="h-3 w-3" style={{ color: NEON }} /> PCI-DSS</span>
        <span>·</span>
        <span className="flex items-center gap-1"><Lock className="h-3 w-3" style={{ color: NEON }} /> 256-bit TLS</span>
        <span>·</span>
        <span className="flex items-center gap-1"><Zap className="h-3 w-3" style={{ color: GOLD }} /> Instant</span>
      </div>
    </div>
  );
}

function Divider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 py-1">
      <div className="flex-1 h-px" style={{ background: BORDER }} />
      <span className="text-[9px] font-bold tracking-[2px]" style={{ color: DIM }}>{label}</span>
      <div className="flex-1 h-px" style={{ background: BORDER }} />
    </div>
  );
}

/* ---- Hosted Fields (direct card entry, no PayPal popup) ---- */
function HostedFieldsCard({
  amount, currency, createOrder, captureOrder, clientToken, onError, onAttempt,
}: {
  amount: number; currency: Ccy;
  createOrder: () => Promise<string>;
  captureOrder: (orderId: string) => Promise<void>;
  clientToken: string | null;
  onError?: (channel: PaymentChannel, error: any) => void;
  onAttempt?: () => void;
}) {
  const [eligible, setEligible] = useState<boolean | null>(null);
  const [fields, setFields] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const paypal = (window as any).paypal;
    if (!paypal?.HostedFields) { setEligible(false); return; }
    if (!clientToken) { setEligible(false); return; }
    if (!paypal.HostedFields.isEligible()) { setEligible(false); return; }
    setEligible(true);

    paypal.HostedFields.render({
      createOrder,
      styles: {
        input: { color: "#ffffff", "font-size": "15px", "font-family": "monospace" },
        ":focus": { color: "#3dd9a6" },
        ".valid": { color: "#3dd9a6" },
        ".invalid": { color: "#ff3355" },
      },
      fields: {
        number: { selector: "#dx-card-number", placeholder: "1234 5678 9012 3456" },
        cvv: { selector: "#dx-card-cvv", placeholder: "CVV" },
        expirationDate: { selector: "#dx-card-expiry", placeholder: "MM/YY" },
      },
    }).then((hf: any) => setFields(hf)).catch((e: any) => {
      logPaymentError({ channel: "hosted_fields", stage: "render", error: e, amount, currency });
      setEligible(false);
    });
  }, [clientToken, currency]);

  const submit = async () => {
    if (!fields) return;
    setErr(null);
    onAttempt?.();
    setSubmitting(true);
    let orderId: string | undefined;
    try {
      const result = await fields.submit({
        cardholderName: name || undefined,
        contingencies: ["SCA_WHEN_REQUIRED"],
      });
      orderId = result.orderId;
      await captureOrder(result.orderId);
    } catch (e: any) {
      logPaymentError({ channel: "hosted_fields", stage: orderId ? "capture" : "submit", error: e, amount, currency, orderId });
      const msg = friendlyPaymentMessage("hosted_fields", e);
      setErr(msg);
      onError?.("hosted_fields", e);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (eligible === null) return null;
  if (!eligible) return null; // Hidden if merchant account doesn't have Advanced Card Processing

  return (
    <div ref={containerRef}>
      <Divider label="💳 DEBIT / CREDIT CARD" />
      <div className="rounded-xl p-3 space-y-2" style={{ background: "rgba(0,0,0,0.3)", border: `1px solid ${BORDER}` }}>
        <FieldLabel>CARD NUMBER</FieldLabel>
        <div id="dx-card-number" style={{ background: "rgba(255,255,255,0.05)", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "10px 12px", height: 44 }} />

        <FieldLabel>CARDHOLDER NAME</FieldLabel>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="John Smith"
          style={{ width: "100%", background: "rgba(255,255,255,0.05)", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "10px 12px", color: "#fff", fontSize: 14, fontFamily: "monospace", outline: "none" }}
        />

        <div className="grid grid-cols-2 gap-2">
          <div>
            <FieldLabel>EXPIRY</FieldLabel>
            <div id="dx-card-expiry" style={{ background: "rgba(255,255,255,0.05)", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "10px 12px", height: 44 }} />
          </div>
          <div>
            <FieldLabel>CVV</FieldLabel>
            <div id="dx-card-cvv" style={{ background: "rgba(255,255,255,0.05)", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "10px 12px", height: 44 }} />
          </div>
        </div>

        {err && (
          <div className="text-[11px] px-2 py-1 rounded-lg" style={{ background: "rgba(255,51,85,0.12)", color: "#ff7a8a" }}>
            {err}
          </div>
        )}

        <DtxButton
          variant="primary"
          size="md"
          fullWidth
          onClick={submit}
          loading={submitting}
          disabled={submitting || !fields}
        >
          {submitting ? "Processing…" : `Pay ${CCY_META[currency].symbol}${amount.toFixed(2)} ${currency}`}
        </DtxButton>

        <div className="flex justify-center gap-1.5 mt-1 opacity-70">
          {["Visa", "MC", "Amex", "Disc"].map((c) => (
            <span key={c} className="text-[9px] px-1.5 py-0.5 rounded" style={{ background: "rgba(255,255,255,0.06)", color: DIM }}>{c}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label className="text-[9px] tracking-[2px] block mt-1 mb-1" style={{ color: DIM }}>{children}</label>;
}

/* ---- Apple Pay ---- */
function ApplePayBtn({
  amount, currency, createOrder, captureOrder, onError, onAttempt,
}: {
  amount: number; currency: Ccy;
  createOrder: () => Promise<string>;
  captureOrder: (orderId: string) => Promise<void>;
  onError?: (channel: PaymentChannel, error: any) => void;
  onAttempt?: () => void;
}) {
  const [ok, setOk] = useState(false);
  const [cfg, setCfg] = useState<any>(null);

  useEffect(() => {
    const paypal = (window as any).paypal;
    if (!paypal?.Applepay) return;
    const APSession = (window as any).ApplePaySession;
    if (!APSession || !APSession.canMakePayments?.()) return;

    (async () => {
      try {
        const ap = paypal.Applepay();
        const config = await ap.config();
        if (!config?.isEligible) return;
        setCfg(config);
        setOk(true);
      } catch (e) {
        logPaymentError({ channel: "apple_pay", stage: "eligibility", error: e, amount, currency });
      }
    })();
  }, [currency]);

  if (!ok || !cfg) return null;

  const pay = async () => {
    onAttempt?.();
    const paypal = (window as any).paypal;
    const APSession = (window as any).ApplePaySession;
    const ap = paypal.Applepay();
    try {
      const session = new APSession(4, {
        countryCode: cfg.countryCode,
        currencyCode: currency,
        merchantCapabilities: cfg.merchantCapabilities,
        supportedNetworks: cfg.supportedNetworks,
        requiredBillingContactFields: ["postalAddress", "name"],
        total: { label: "DreamX", type: "final", amount: amount.toFixed(2) },
      });

      session.onvalidatemerchant = async (e: any) => {
        try {
          const m = await ap.validateMerchant({ validationUrl: e.validationURL });
          session.completeMerchantValidation(m.merchantSession);
        } catch (err: any) {
          logPaymentError({ channel: "apple_pay", stage: "validate_merchant", error: err, amount, currency });
          session.abort();
          onError?.("apple_pay", err);
          toast.error(friendlyPaymentMessage("apple_pay", err) || "Apple Pay validation failed");
        }
      };

      session.onpaymentauthorized = async (e: any) => {
        let orderId: string | undefined;
        try {
          orderId = await createOrder();
          await ap.confirmOrder({
            orderId,
            token: e.payment.token,
            billingContact: e.payment.billingContact,
          });
          session.completePayment(APSession.STATUS_SUCCESS);
          await captureOrder(orderId);
        } catch (err: any) {
          logPaymentError({ channel: "apple_pay", stage: orderId ? "capture" : "confirm", error: err, amount, currency, orderId });
          session.completePayment(APSession.STATUS_FAILURE);
          onError?.("apple_pay", err);
          toast.error(friendlyPaymentMessage("apple_pay", err));
        }
      };

      session.begin();
    } catch (err: any) {
      logPaymentError({ channel: "apple_pay", stage: "init", error: err, amount, currency });
      onError?.("apple_pay", err);
      toast.error(friendlyPaymentMessage("apple_pay", err) || "Apple Pay unavailable");
    }
  };

  return (
    <button onClick={pay}
      className="w-full rounded-xl py-3 flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
      style={{ background: "#000", color: "#fff", fontWeight: 700, fontSize: 15, border: "1px solid rgba(255,255,255,0.15)" }}>
      <span style={{ fontSize: 18 }}></span> Pay
    </button>
  );
}

/* ---- Google Pay ---- */
function GooglePayBtn({
  amount, currency, createOrder, captureOrder, onError, onAttempt,
}: {
  amount: number; currency: Ccy;
  createOrder: () => Promise<string>;
  captureOrder: (orderId: string) => Promise<void>;
  onError?: (channel: PaymentChannel, error: any) => void;
  onAttempt?: () => void;
}) {
  const [ok, setOk] = useState(false);
  const clientRef = useRef<any>(null);
  const cfgRef = useRef<any>(null);

  useEffect(() => {
    let cancelled = false;
    const start = async () => {
      const paypal = (window as any).paypal;
      const goog = (window as any).google;
      if (!paypal?.Googlepay || !goog?.payments?.api?.PaymentsClient) {
        // Retry briefly while pay.js loads
        return setTimeout(() => !cancelled && start(), 600);
      }
      try {
        const gp = paypal.Googlepay();
        const config = await gp.config();
        if (!config?.allowedPaymentMethods) return;
        const env = (config.environment || "TEST").toUpperCase();
        const client = new goog.payments.api.PaymentsClient({ environment: env });
        const ready = await client.isReadyToPay({
          apiVersion: 2, apiVersionMinor: 0,
          allowedPaymentMethods: config.allowedPaymentMethods,
        });
        if (!ready.result) return;
        clientRef.current = client;
        cfgRef.current = config;
        if (!cancelled) setOk(true);
      } catch (e) {
        logPaymentError({ channel: "google_pay", stage: "eligibility", error: e, amount, currency });
      }
    };
    start();
    return () => { cancelled = true; };
  }, [currency]);

  if (!ok) return null;

  const pay = async () => {
    onAttempt?.();
    let orderId: string | undefined;
    try {
      const paypal = (window as any).paypal;
      const gp = paypal.Googlepay();
      const config = cfgRef.current;
      const data = await clientRef.current.loadPaymentData({
        apiVersion: 2, apiVersionMinor: 0,
        allowedPaymentMethods: config.allowedPaymentMethods,
        transactionInfo: {
          totalPriceStatus: "FINAL",
          totalPrice: amount.toFixed(2),
          currencyCode: currency,
          countryCode: config.countryCode || "US",
        },
        merchantInfo: config.merchantInfo || { merchantName: "DreamX" },
      });
      orderId = await createOrder();
      await gp.confirmOrder({ orderId, paymentMethodData: data.paymentMethodData });
      await captureOrder(orderId);
    } catch (err: any) {
      if (err?.statusCode === "CANCELED") {
        logPaymentError({ channel: "google_pay", stage: "user_cancel", error: err, amount, currency, orderId });
        return;
      }
      logPaymentError({ channel: "google_pay", stage: orderId ? "capture" : "confirm", error: err, amount, currency, orderId });
      onError?.("google_pay", err);
      toast.error(friendlyPaymentMessage("google_pay", err));
    }
  };

  return (
    <button onClick={pay}
      className="w-full rounded-xl py-3 flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
      style={{ background: "#fff", color: "#3c4043", fontWeight: 700, fontSize: 15, border: "1px solid #dadce0" }}>
      <span style={{ color: "#4285F4" }}>G</span>
      <span style={{ color: "#EA4335" }}>o</span>
      <span style={{ color: "#FBBC04" }}>o</span>
      <span style={{ color: "#4285F4" }}>g</span>
      <span style={{ color: "#34A853" }}>l</span>
      <span style={{ color: "#EA4335" }}>e</span>
      <span className="ml-1">Pay</span>
    </button>
  );
}

/* =============== INLINE PAYMENT ERROR BANNER =============== */
function PaymentErrorBanner({
  channel, message, onDismiss, onSwitchToCrypto,
}: {
  channel: PaymentChannel;
  message: string;
  onDismiss: () => void;
  onSwitchToCrypto: () => void;
}) {
  const label =
    channel === "apple_pay" ? "Apple Pay" :
    channel === "google_pay" ? "Google Pay" :
    "Card payment";
  return (
    <div
      role="alert"
      className="rounded-xl p-3 flex items-start gap-2.5 animate-in fade-in slide-in-from-top-1"
      style={{
        background: "rgba(255,51,85,0.10)",
        border: "1px solid rgba(255,51,85,0.45)",
        boxShadow: "0 4px 18px rgba(255,51,85,0.18)",
      }}
    >
      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" style={{ color: "#ff7a8a" }} />
      <div className="flex-1 min-w-0">
        <div className="text-[11px] tracking-[2px] font-extrabold mb-0.5" style={{ color: "#ff7a8a" }}>
          {label.toUpperCase()} FAILED
        </div>
        <div className="text-[12px] leading-snug" style={{ color: "#ffd0d6" }}>{message}</div>
        <div className="flex flex-wrap gap-2 mt-2">
          <DtxButton
            variant="primary"
            size="sm"
            onClick={onDismiss}
          >
            Try again
          </DtxButton>
          <DtxButton
            variant="secondary"
            size="sm"
            onClick={onSwitchToCrypto}
          >
            Use crypto instead
          </DtxButton>
          <button
            onClick={onDismiss}
            aria-label="Dismiss"
            className="ml-auto rounded-lg px-2 py-1.5 text-[11px] transition-all active:scale-95"
            style={{ color: DIM }}
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}


/* =============== PAYPAL ERROR SCREEN =============== */
function PayPalErrorScreen({ message, onRetry, onSwitchToCrypto }: { message: string; onRetry: () => void; onSwitchToCrypto: () => void }) {
  const isNetwork = /network|csp|block|failed to load/i.test(message);
  const isClientId = /client.?id|rejected|recognized/i.test(message);

  return (
    <div className="rounded-xl overflow-hidden"
      style={{ background: BG, border: `1px solid #ff686855` }}>
      {/* Header */}
      <div className="flex items-start gap-3 px-4 py-3"
        style={{ background: "linear-gradient(90deg, #ff686822, transparent)", borderBottom: `1px solid #ff686833` }}>
        <div className="flex h-9 w-9 items-center justify-center rounded-full shrink-0"
          style={{ background: "#ff686822", border: "1px solid #ff686855" }}>
          {isNetwork ? <ShieldOff className="h-4 w-4" style={{ color: "#ff8a8a" }} />
            : <AlertTriangle className="h-4 w-4" style={{ color: "#ff8a8a" }} />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-extrabold" style={{ color: "#ffb4b4" }}>
            {isNetwork ? "PayPal was blocked" : isClientId ? "PayPal credentials issue" : "PayPal unavailable"}
          </div>
          <div className="text-[10.5px] mt-0.5 leading-snug" style={{ color: DIM }}>
            {message}
          </div>
        </div>
      </div>

      {/* Body */}
      {isNetwork ? (
        <div className="px-4 py-3 space-y-3">
          <div className="text-[11px] leading-relaxed" style={{ color: TEXT }}>
            Your browser couldn't reach <span className="font-mono" style={{ color: GOLD }}>www.paypal.com</span>.
            This is almost always caused by an <b>ad blocker, privacy extension, or DNS filter</b> on your device or
            network — PayPal's checkout script is on most blocklists.
          </div>

          <div className="rounded-lg p-3 space-y-2"
            style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
            <div className="text-[10px] tracking-[2px] font-extrabold" style={{ color: NEON }}>
              HOW TO FIX (30 SECONDS)
            </div>
            <Step n={1} icon={ShieldOff}
              title="Disable ad / tracker blocker"
              body={<>Brave Shields, AdGuard, 1Blocker, uBlock, Pi-hole, NextDNS — pause it for <b style={{ color: GOLD }}>dreamcoin74.com</b> and reload.</>}
            />
            <Step n={2} icon={Wifi}
              title="Switch network"
              body="Try mobile data instead of Wi-Fi (corporate / school / public Wi-Fi often blocks paypal.com)."
            />
            <Step n={3} icon={ExternalLink}
              title="Try a different browser"
              body="Plain Safari or Chrome with no extensions usually works straight away."
            />
          </div>

          <button onClick={onSwitchToCrypto}
            className="w-full flex items-center justify-center gap-2 rounded-lg py-2.5 text-[11px] font-extrabold tracking-wide active:scale-95 transition-transform"
            style={{ background: `linear-gradient(135deg, ${GOLD}, #ff9500)`, color: "#1a0b00", boxShadow: `0 0 14px ${GOLD}55` }}>
            <Bitcoin className="h-3.5 w-3.5" /> PAY WITH CRYPTO INSTEAD
          </button>
        </div>
      ) : (
        <div className="px-4 py-3 space-y-3">
          <div className="text-[11px] leading-relaxed" style={{ color: TEXT }}>
            The payment provider rejected the configuration. This is a server-side issue — please contact support
            or pay with crypto in the meantime.
          </div>
          <button onClick={onSwitchToCrypto}
            className="w-full flex items-center justify-center gap-2 rounded-lg py-2.5 text-[11px] font-extrabold tracking-wide active:scale-95 transition-transform"
            style={{ background: `linear-gradient(135deg, ${GOLD}, #ff9500)`, color: "#1a0b00", boxShadow: `0 0 14px ${GOLD}55` }}>
            <Bitcoin className="h-3.5 w-3.5" /> PAY WITH CRYPTO INSTEAD
          </button>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2 px-4 py-3" style={{ borderTop: `1px solid ${BORDER}` }}>
        <div className="flex-1">
          <DtxButton
            variant="primary"
            size="md"
            fullWidth
            onClick={onRetry}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Reload & retry
          </DtxButton>
        </div>
        <a href="https://www.paypal.com/sdk/js?client-id=test&currency=USD" target="_blank" rel="noreferrer"
          className="flex items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-[11px] font-extrabold tracking-wide"
          style={{ background: SURFACE, color: TEXT, border: `1px solid ${BORDER}` }}>
          <ExternalLink className="h-3.5 w-3.5" /> TEST
        </a>
      </div>
    </div>
  );
}

function Step({ n, icon: Icon, title, body }: { n: number; icon: any; title: string; body: React.ReactNode }) {
  return (
    <div className="flex gap-2.5">
      <div className="flex h-6 w-6 items-center justify-center rounded-full shrink-0 text-[10px] font-black"
        style={{ background: `${NEON}22`, color: NEON, border: `1px solid ${NEON}55` }}>{n}</div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <Icon className="h-3 w-3" style={{ color: GOLD }} />
          <span className="text-[11px] font-extrabold" style={{ color: TEXT }}>{title}</span>
        </div>
        <div className="text-[10.5px] mt-0.5 leading-snug" style={{ color: DIM }}>{body}</div>
      </div>
    </div>
  );
}

function FirstDepositInfoBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("casino_wallets")
        .select("total_deposited")
        .eq("user_id", user.id)
        .eq("currency", "USDT")
        .maybeSingle();
      if (!data || Number(data.total_deposited ?? 0) === 0) setShow(true);
    })();
  }, []);
  if (!show) return null;
  return (
    <div className="rounded-2xl px-4 py-3 flex items-center gap-2"
      style={{ background: "linear-gradient(90deg,#00331a,#00802B33)", border: "1px solid #3dd9a655", boxShadow: "0 0 16px #3dd9a622" }}>
      <Gift className="h-5 w-5 shrink-0" style={{ color: "#3dd9a6" }} />
      <div className="text-[12px] font-bold" style={{ color: "#bff5d4" }}>
        🎁 Your first deposit gets 100% bonus! Deposit $10+ to unlock $10 free USDT
      </div>
    </div>
  );
}

// ============================================================
// UPI Section — Razorpay Checkout (UPI / Cards / NetBanking / Wallets)
// Auto-verified via signature + webhook. No admin intervention.
// ============================================================
const RZP_SDK_URL = "https://checkout.razorpay.com/v1/checkout.js";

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

function UpiSection() {
  const [inr, setInr] = useState("500");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState<{ usdt: number } | null>(null);
  const [recent, setRecent] = useState<any[]>([]);

  const amountNum = Number(inr) || 0;
  const usdtAmount = amountNum / 83;

  const loadRecent = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data } = await supabase
      .from("razorpay_orders" as any)
      .select("id,amount_inr,amount_usdt,status,credited,method,created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(5);
    setRecent((data as any[]) || []);
  };
  useEffect(() => { loadRecent(); }, [success]);

  const handlePay = async () => {
    if (amountNum < 100) { toast.error("Minimum ₹100"); return; }
    if (amountNum > 500000) { toast.error("Maximum ₹5,00,000"); return; }

    setLoading(true);
    try {
      const sdkOk = await loadRazorpay();
      if (!sdkOk) throw new Error("Failed to load Razorpay. Check your connection.");

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Please sign in");

      const { data, error } = await supabase.functions.invoke("create-razorpay-order", {
        body: { amount_inr: amountNum },
      });
      if (error || !data?.order_id) throw new Error(data?.error || error?.message || "Order failed");

      const rzp = new (window as any).Razorpay({
        key: data.key_id,
        amount: data.amount_paise,
        currency: "INR",
        name: "DreamX Casino",
        description: `Add $${usdtAmount.toFixed(2)} USDT`,
        image: "https://dreamcoin74.com/icon-512.png",
        order_id: data.order_id,
        prefill: { email: data.email || user.email || "" },
        theme: { color: "#ff8d2a" },
        handler: async (resp: any) => {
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
              toast.error(vData?.error || "Verification pending — webhook will credit shortly");
            } else {
              setSuccess({ usdt: Number(vData.amount_usdt) });
              toast.success(`Credited $${Number(vData.amount_usdt).toFixed(2)} USDT`);
            }
          } catch (e: any) {
            logPaymentError({ channel: "hosted_fields", stage: "capture", error: e, amount: amountNum, currency: "INR", orderId: resp.razorpay_order_id });
            toast.error("Verification failed — contact support if not credited in 5 min");
          } finally {
            setLoading(false);
          }
        },
        modal: { ondismiss: () => setLoading(false) },
      });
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

  if (success) {
    return (
      <div className="rounded-2xl p-6 text-center space-y-3" style={card}>
        <Confetti />
        <div className="inline-flex h-14 w-14 items-center justify-center rounded-full mx-auto"
          style={{ background: `${NEON}22`, border: `1px solid ${NEON}` }}>
          <ShieldCheck className="h-7 w-7" style={{ color: NEON }} />
        </div>
        <div className="text-lg font-extrabold" style={{ color: TEXT }}>Payment successful!</div>
        <div className="text-2xl font-black" style={{ color: GOLD }}>+${success.usdt.toFixed(2)} USDT</div>
        <div className="text-xs" style={{ color: DIM }}>Funds available instantly in your wallet.</div>
        <DtxButton
          variant="secondary"
          size="sm"
          onClick={() => setSuccess(null)}
        >
          Deposit more
        </DtxButton>
        {recent.length > 0 && <RecentList items={recent} />}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Amount */}
      <div className="rounded-2xl p-4 space-y-3" style={card}>
        <label className="text-[11px] font-bold tracking-wider uppercase" style={{ color: DIM }}>
          Amount (INR)
        </label>
        <div className="flex items-center gap-2">
          <span className="text-2xl font-black" style={{ color: GOLD }}>₹</span>
          <input
            type="number" inputMode="numeric" min={100} max={500000} value={inr}
            onChange={(e) => setInr(e.target.value)}
            className="flex-1 bg-transparent outline-none text-2xl font-black"
            style={{ color: TEXT }}
            placeholder="500"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          {[100, 500, 1000, 2500, 5000, 10000].map((v) => (
            <button key={v} onClick={() => setInr(String(v))}
              className="rounded-lg px-3 py-1.5 text-xs font-bold"
              style={{ background: SURFACE2, border: `1px solid ${BORDER}`, color: TEXT }}>
              ₹{v.toLocaleString("en-IN")}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span style={{ color: DIM }}>≈ ${usdtAmount.toFixed(2)} USDT</span>
          <span style={{ color: DIM }}>Rate: ₹83 = $1</span>
        </div>
      </div>

      {/* Methods preview */}
      <div className="rounded-2xl p-4 space-y-2" style={card}>
        <div className="text-[11px] font-bold tracking-wider uppercase" style={{ color: DIM }}>
          Supported payment methods
        </div>
        <div className="grid grid-cols-4 gap-2 text-center text-[10px] font-bold" style={{ color: TEXT }}>
          {[
            { label: "UPI", sub: "GPay · PhonePe · Paytm" },
            { label: "Cards", sub: "Visa · MC · Rupay" },
            { label: "Netbank", sub: "All major banks" },
            { label: "Wallets", sub: "Paytm · Amazon" },
          ].map((m) => (
            <div key={m.label} className="rounded-lg p-2"
              style={{ background: SURFACE2, border: `1px solid ${BORDER}` }}>
              <div style={{ color: NEON }}>{m.label}</div>
              <div className="text-[9px] mt-0.5" style={{ color: DIM }}>{m.sub}</div>
            </div>
          ))}
        </div>
      </div>

      <DtxButton
        variant="primary"
        size="lg"
        fullWidth
        onClick={handlePay}
        loading={loading}
        disabled={loading || amountNum < 100 || amountNum > 500000}
        leftIcon={!loading ? <Zap className="h-5 w-5" /> : undefined}
      >
        {loading ? "Opening Razorpay…" : `Pay ₹${amountNum.toLocaleString("en-IN")} via UPI / Card`}
      </DtxButton>

      <div className="flex items-center justify-center gap-1.5 text-[10px]" style={{ color: DIM }}>
        <Lock className="h-3 w-3" /> Secured by Razorpay · PCI DSS Level 1
      </div>

      {recent.length > 0 && <RecentList items={recent} />}
    </div>
  );
}

function RecentList({ items }: { items: any[] }) {
  return (
    <div className="rounded-2xl p-4 space-y-2" style={card}>
      <div className="text-[11px] font-bold tracking-wider uppercase" style={{ color: DIM }}>
        Recent payments
      </div>
      {items.map((it) => {
        const isCredited = it.credited === true || it.status === "paid" || it.status === "credited";
        const isFailed = it.status === "failed" || it.status === "rejected";
        const tone = isCredited ? { c: "#3dd9a6", l: "Credited" }
                  : isFailed   ? { c: "#ff5577", l: "Failed" }
                  : { c: "#ffcc00", l: "Pending" };
        return (
          <div key={it.id} className="flex items-center justify-between text-xs rounded-lg p-2.5"
            style={{ background: SURFACE2, border: `1px solid ${BORDER}` }}>
            <div>
              <div className="font-bold" style={{ color: TEXT }}>₹{Number(it.amount_inr).toFixed(0)}
                {it.amount_usdt && <span className="text-[10px] ml-1" style={{ color: DIM }}>≈ ${Number(it.amount_usdt).toFixed(2)}</span>}
              </div>
              <div className="font-mono text-[10px]" style={{ color: DIM }}>
                {it.method ? it.method.toUpperCase() : (it.utr_reference ? `UTR ${String(it.utr_reference).slice(0, 14)}` : "Razorpay")}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-bold" style={{ color: tone.c }}>{tone.l}</div>
              <div className="text-[9px]" style={{ color: DIM }}>
                {new Date(it.created_at).toLocaleString()}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* =============== CCAVENUE NETBANKING SECTION =============== */
function CCAvenueSection() {
  const [amount, setAmount] = useState("500");
  const [busy, setBusy] = useState(false);
  const amt = Number(amount) || 0;
  const usdt = (amt * 0.10).toFixed(2); // ₹10 = 1 USDT

  const submit = async () => {
    if (amt < 100) return toast.error("Minimum ₹100");
    if (amt > 500000) return toast.error("Maximum ₹5,00,000");
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-ccavenue-order", {
        body: { amount: amt, currency: "INR" },
      });
      if (error || (data as any)?.error) {
        toast.error((data as any)?.error || error?.message || "Could not start payment");
        return;
      }
      const { redirectUrl, formData } = data as any;
      // Auto-submit hidden form to CCAvenue
      const form = document.createElement("form");
      form.method = "POST";
      form.action = redirectUrl;
      Object.entries(formData || {}).forEach(([k, v]) => {
        const i = document.createElement("input");
        i.type = "hidden"; i.name = k; i.value = String(v);
        form.appendChild(i);
      });
      document.body.appendChild(form);
      form.submit();
    } catch (e: any) {
      toast.error(e?.message || "Payment failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-2xl p-4" style={card}>
        <div className="text-[10px] tracking-[2px] font-bold mb-2" style={{ color: DIM }}>NETBANKING · UPI · CARDS (CCAvenue)</div>
        <div className="grid grid-cols-4 gap-1.5 mb-3">
          {[500, 1000, 2500, 5000].map(p => (
            <button key={p} onClick={() => setAmount(String(p))}
              className="rounded-lg py-2 text-xs font-extrabold transition active:scale-95"
              style={amt === p
                ? { background: `${NEON}22`, color: NEON, border: `1px solid ${NEON}` }
                : { background: SURFACE, color: DIM, border: `1px solid ${BORDER}` }}>
              ₹{p}
            </button>
          ))}
        </div>
        <div className="rounded-xl p-3 mb-3 flex items-center gap-2" style={{ background: BG, border: `1px solid ${BORDER}` }}>
          <span className="text-base font-black" style={{ color: TEXT }}>₹</span>
          <input
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))}
            placeholder="Amount in INR"
            className="flex-1 bg-transparent outline-none text-lg font-black tabular-nums"
            style={{ color: TEXT }}
          />
          <span className="text-[10px] font-bold" style={{ color: DIM }}>≈ ${usdt} USDT</span>
        </div>
        <div className="text-[10px] mb-3" style={{ color: DIM }}>
          Rate: <span style={{ color: NEON }}>₹10 = 1 USDT</span> · Min ₹100 · Max ₹5,00,000
        </div>
        <DtxButton
          variant="primary"
          size="md"
          fullWidth
          onClick={submit}
          loading={busy}
          disabled={busy || amt < 100}
        >
          Pay with NetBanking
        </DtxButton>
      </div>
      <div className="text-[10px] text-center" style={{ color: DIM }}>
        Powered by CCAvenue · Supports NetBanking from all major Indian banks
      </div>
    </div>
  );
}

