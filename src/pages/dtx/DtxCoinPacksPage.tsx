import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2, Sparkles, Coins, Crown, Flame, LogIn, Lock } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

const BG = "#0a0a0a";
const SURFACE = "#161616";
const BORDER = "rgba(61,217,166,0.18)";
const MINT = "#3dd9a6";
const ORANGE = "#ff8d2a";
const GOLD = "#ffcc00";
const TEXT = "#ffffff";
const DIM = "#9aa1a8";

const clientToken = import.meta.env.VITE_PAYMENTS_CLIENT_TOKEN as string | undefined;
const isTestMode = !!clientToken?.startsWith("pk_test_");

type Pack = {
  id: "starter" | "player" | "roller" | "whale";
  amount: number;
  label: string;
  bonusPct: number;
  badge?: string;
  Icon: any;
  accent: string;
  featured?: boolean;
};

const PACKS: Pack[] = [
  { id: "starter", amount: 10,  label: "Starter Pack", bonusPct: 0,  Icon: Coins,    accent: MINT },
  { id: "player",  amount: 50,  label: "Player Pack",  bonusPct: 5,  Icon: Sparkles, accent: ORANGE, badge: "Popular", featured: true },
  { id: "roller",  amount: 100, label: "High Roller",  bonusPct: 10, Icon: Flame,    accent: ORANGE },
  { id: "whale",   amount: 500, label: "Whale Pack",   bonusPct: 15, Icon: Crown,    accent: GOLD,   badge: "Best Value" },
];

export default function DtxCoinPacksPage() {
  const navigate = useNavigate();
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [customAmount, setCustomAmount] = useState("");
  const [isAuthed, setIsAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => setIsAuthed(!!session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => setIsAuthed(!!session));
    return () => sub.subscription.unsubscribe();
  }, []);

  function goSignIn() {
    const redirect = encodeURIComponent("/dtx/coin-packs");
    navigate(`/login?redirect=${redirect}`);
  }

  async function startCheckout(packId?: string, amount?: number) {
    const key = packId ?? "custom";
    if (loadingId) return;
    if (!isAuthed) {
      toast.error("Please sign in to buy a coin pack.");
      return;
    }
    setLoadingId(key);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast.error("Please sign in to buy a coin pack.");
        setIsAuthed(false);
        return;
      }

      const origin = window.location.origin;
      const success_url = `${origin}/dtx/wallet?topup=success&session_id={CHECKOUT_SESSION_ID}`;
      const cancel_url = `${origin}/dtx/coin-packs?topup=cancelled`;

      const body: Record<string, unknown> = { success_url, cancel_url, returnUrl: success_url };
      if (packId) body.pack_id = packId;
      else if (amount) body.amount = amount;

      const { data, error } = await supabase.functions.invoke("create-fiat-topup", { body });
      if (error) throw error;
      const redirectUrl = (data as any)?.url || (data as any)?.checkout_url;
      if (redirectUrl) {
        window.location.href = redirectUrl;
        return;
      }
      throw new Error((data as any)?.error || "Unable to start checkout");
    } catch (e: any) {
      toast.error(e?.message || "Checkout failed. Please try again.");
    } finally {
      setLoadingId(null);
    }
  }

  return (
    <div className="min-h-screen pb-32" style={{ background: BG, color: TEXT, fontFamily: "DM Sans, system-ui, sans-serif" }}>
      {isTestMode && (
        <div className="w-full px-4 py-2 text-center text-xs"
             style={{ background: "rgba(255,141,42,0.12)", color: ORANGE, borderBottom: `1px solid ${BORDER}` }}>
          Test mode — use card 4242 4242 4242 4242, any future expiry & CVC.
        </div>
      )}

      <header className="sticky top-0 z-30 flex items-center gap-3 px-4 py-3"
              style={{ background: BG, borderBottom: `1px solid ${BORDER}` }}>
        <button onClick={() => navigate(-1)} className="p-2 rounded-lg"
                style={{ background: SURFACE, border: `1px solid ${BORDER}` }} aria-label="Back">
          <ArrowLeft size={18} />
        </button>
        <div className="flex-1">
          <h1 className="text-lg" style={{ fontFamily: "Syne, sans-serif", fontWeight: 700 }}>Coin Packs</h1>
          <p className="text-xs" style={{ color: DIM }}>Instant USDT credit. Card / Apple Pay / Google Pay.</p>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-5 space-y-4">
        {isAuthed === false && (
          <section
            className="rounded-2xl p-4 flex items-start gap-3"
            style={{
              background: "linear-gradient(135deg, rgba(255,141,42,0.12), rgba(255,204,0,0.06))",
              border: `1px solid rgba(255,141,42,0.45)`,
            }}
            role="alert"
          >
            <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                 style={{ background: "rgba(0,0,0,0.35)", color: ORANGE }}>
              <Lock size={18} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold mb-0.5" style={{ fontFamily: "Syne, sans-serif" }}>
                Sign in to buy a coin pack
              </div>
              <div className="text-xs" style={{ color: DIM }}>
                You need an account so we can credit USDT to your wallet instantly after payment.
              </div>
            </div>
            <button
              onClick={goSignIn}
              className="px-3 py-2 rounded-lg text-xs font-black inline-flex items-center gap-1 shrink-0"
              style={{ background: ORANGE, color: "#000" }}
            >
              <LogIn size={14} /> Sign in
            </button>
          </section>
        )}

        <section
          className="rounded-2xl p-5 relative overflow-hidden"
          style={{ background: `linear-gradient(135deg, ${SURFACE} 0%, #0d0d0d 100%)`, border: `1px solid ${BORDER}` }}
        >
          <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full opacity-20"
               style={{ background: `radial-gradient(circle, ${MINT} 0%, transparent 70%)` }} />
          <h2 className="text-xl mb-1" style={{ fontFamily: "Syne, sans-serif", fontWeight: 800 }}>
            Top up & play instantly
          </h2>
          <p className="text-sm" style={{ color: DIM }}>
            1 USD = 1 USDT credited to your wallet. No waiting, no on-chain confirmations.
          </p>
        </section>




        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {PACKS.map((p) => {
            const loading = loadingId === p.id;
            const total = p.amount * (1 + p.bonusPct / 100);
            return (
              <button
                key={p.id}
                onClick={() => startCheckout(p.id)}
                disabled={!!loadingId}
                className="text-left rounded-2xl p-4 relative transition-transform active:scale-[0.98] disabled:opacity-60"
                style={{
                  background: p.featured
                    ? `linear-gradient(135deg, rgba(255,141,42,0.14) 0%, ${SURFACE} 70%)`
                    : SURFACE,
                  border: `1px solid ${p.featured ? "rgba(255,141,42,0.4)" : BORDER}`,
                }}
              >
                {p.badge && (
                  <span
                    className="absolute top-3 right-3 text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full"
                    style={{ background: p.accent, color: "#000", fontWeight: 700 }}
                  >
                    {p.badge}
                  </span>
                )}
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center"
                       style={{ background: "rgba(255,255,255,0.04)", color: p.accent }}>
                    <p.Icon size={20} />
                  </div>
                  <div>
                    <div className="text-sm" style={{ color: DIM }}>{p.label}</div>
                    <div className="text-2xl" style={{ fontFamily: "Space Mono, monospace", fontWeight: 700 }}>
                      ${p.amount}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs" style={{ color: DIM }}>
                    Credited: <span style={{ color: TEXT, fontWeight: 700 }}>${total.toFixed(2)}</span>
                    {p.bonusPct > 0 && <span style={{ color: p.accent }}> · +{p.bonusPct}%</span>}
                  </span>
                  <span
                    className="text-xs px-3 py-1.5 rounded-lg inline-flex items-center gap-1"
                    style={{ background: p.accent, color: "#000", fontWeight: 700 }}
                  >
                    {loading ? <Loader2 size={12} className="animate-spin" /> : "Buy"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <section
          className="rounded-2xl p-4 space-y-3"
          style={{ background: SURFACE, border: `1px solid ${BORDER}` }}
        >
          <div>
            <div className="text-sm font-bold mb-1" style={{ fontFamily: "Syne, sans-serif" }}>Custom Amount</div>
            <div className="text-xs" style={{ color: DIM }}>Top up any amount from $10 to $100,000.</div>
          </div>
          <div className="flex gap-2">
            <div className="flex items-center flex-1 rounded-xl px-3"
                 style={{ background: "#0d0d0d", border: `1px solid ${BORDER}` }}>
              <span className="text-sm mr-2" style={{ color: DIM }}>$</span>
              <input
                type="number"
                min={10}
                step={1}
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                placeholder="50"
                className="flex-1 bg-transparent py-3 outline-none text-base"
                style={{ color: TEXT }}
              />
            </div>
            <button
              onClick={() => {
                const n = Number(customAmount);
                if (!Number.isFinite(n) || n < 10) {
                  toast.error("Minimum is $10");
                  return;
                }
                startCheckout(undefined, Math.round(n * 100) / 100);
              }}
              disabled={!!loadingId}
              className="px-5 rounded-xl text-sm font-black disabled:opacity-60 inline-flex items-center gap-1"
              style={{ background: MINT, color: "#000" }}
            >
              {loadingId === "custom" ? <Loader2 size={14} className="animate-spin" /> : "Buy"}
            </button>
          </div>
        </section>

        <p className="text-[11px] text-center mt-3" style={{ color: DIM }}>
          Payments are processed securely by Stripe. Funds are credited automatically
          to your wallet once the charge is confirmed.
        </p>
      </main>
    </div>
  );
}
