import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import DtxButton from "@/components/ui/DtxButton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import {
  Loader2, Sparkles, ArrowRight, ArrowLeft, Check,
  Bitcoin, Coins, ShieldCheck, Dice5, Wallet, Trophy, Gift,
} from "lucide-react";
import PinSetup from "@/components/casino/PinSetup";

const STEPS = ["Welcome", "Currency", "Security", "Tour"] as const;
const CURRENCIES = [
  { code: "USDT", label: "Tether", icon: Coins, hint: "Stable · default" },
  { code: "BTC", label: "Bitcoin", icon: Bitcoin, hint: "OG crypto" },
  { code: "ETH", label: "Ethereum", icon: Coins, hint: "Smart contracts" },
  { code: "SOL", label: "Solana", icon: Coins, hint: "Fast & cheap" },
];
const TOUR = [
  { icon: Dice5, title: "100+ Provably-Fair Games", body: "Crash, mines, dice, plinko & more — every roll verifiable." },
  { icon: Wallet, title: "Instant Crypto Wallet", body: "Deposit BTC, ETH, USDT in one click. No middlemen." },
  { icon: Gift, title: "Daily Promotions", body: "Cashback, free spins and reload bonuses every day." },
  { icon: Trophy, title: "VIP Rewards", body: "Climb tiers — earn rakeback, custom limits & a host." },
];

export default function DtxOnboardingPage() {
  const navigate = useNavigate();
  const [bootstrapping, setBootstrapping] = useState(true);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(0);
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [currency, setCurrency] = useState("USDT");
  const [tourIdx, setTourIdx] = useState(0);

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { navigate("/login", { replace: true }); return; }
      setEmail(session.user.email ?? "");
      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name, onboarding_completed, onboarding_step, preferred_currency")
        .eq("id", session.user.id)
        .maybeSingle();
      if (profile?.onboarding_completed) {
        navigate("/dtx", { replace: true });
        return;
      }
      setFullName(profile?.full_name ?? "");
      setCurrency(profile?.preferred_currency ?? "USDT");
      setStep(Math.min(profile?.onboarding_step ?? 0, STEPS.length - 1));
      setBootstrapping(false);
    })();
  }, [navigate]);

  const initials = useMemo(() => {
    const src = (fullName || email || "DreamX").trim();
    const parts = src.split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] ?? "C") + (parts[1]?.[0] ?? src[1] ?? "7")).toUpperCase();
  }, [fullName, email]);

  const persistStep = async (next: number, patch: Record<string, any> = {}) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    // Upsert so the row self-heals if it's missing for any reason.
    await supabase
      .from("profiles")
      .upsert(
        { id: session.user.id, email: session.user.email ?? null, onboarding_step: next, ...patch },
        { onConflict: "id" },
      );
  };

  const goNext = async () => {
    setSaving(true);
    try {
      if (step === 0) {
        const name = fullName.trim();
        if (name.length < 2) { toast.error("Please enter your name"); setSaving(false); return; }
        await persistStep(1, { full_name: name });
        setStep(1);
      } else if (step === 1) {
        await persistStep(2, { preferred_currency: currency });
        setStep(2);
      } else if (step === 2) {
        await persistStep(3);
        setStep(3);
      } else {
        await persistStep(STEPS.length - 1, { onboarding_completed: true });
        toast.success("You're all set — welcome to DreamX!");
        navigate("/dtx", { replace: true });
      }
    } catch (e: any) {
      toast.error(e?.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const skipAll = async () => {
    setSaving(true);
    await persistStep(STEPS.length - 1, { onboarding_completed: true });
    navigate("/dtx", { replace: true });
  };

  if (bootstrapping) {
    return (
      <div className="min-h-screen grid place-items-center bg-[#06231a]">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full font-sans relative overflow-hidden text-white"
         style={{ background: "radial-gradient(circle at 20% 0%, #0d3d2c 0%, #06231a 55%, #03150f 100%)" }}>
      {/* ambient glow */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 -left-40 h-[560px] w-[560px] rounded-full bg-emerald-500/15 blur-[140px] animate-[pulse_8s_ease-in-out_infinite]" />
        <div className="absolute -bottom-40 -right-40 h-[640px] w-[640px] rounded-full bg-amber-400/10 blur-[160px] animate-[pulse_10s_ease-in-out_infinite]" />
        <div className="absolute inset-0 opacity-[0.04]"
             style={{ backgroundImage: "linear-gradient(rgba(16,185,129,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(16,185,129,0.6) 1px, transparent 1px)", backgroundSize: "40px 40px" }} />
      </div>

      <div className="relative z-10 max-w-xl mx-auto px-5 py-8 sm:py-14">
        {/* progress */}
        <div className="flex items-center justify-between mb-6">
          <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/10 backdrop-blur px-3 py-1 ring-1 ring-emerald-400/40 text-[10px] uppercase tracking-[0.25em] text-emerald-300">
            <Sparkles className="h-3 w-3" /> Getting started
          </span>
          <button onClick={skipAll} className="text-xs text-emerald-200/60 hover:text-white transition">
            Skip for now
          </button>
        </div>

        <div className="flex items-center gap-2 mb-8">
          {STEPS.map((s, i) => (
            <div key={s} className="flex-1">
              <div
                className={`h-1.5 rounded-full transition-all ${
                  i < step
                    ? "bg-emerald-400"
                    : i === step
                    ? "bg-emerald-400 shadow-[0_0_14px_rgba(16,185,129,0.7)]"
                    : "bg-white/10"
                }`}
              />
              <div className={`mt-1.5 text-[10px] uppercase tracking-wider ${i === step ? "text-emerald-300" : "text-emerald-200/40"}`}>
                {s}
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-3xl bg-emerald-950/40 backdrop-blur-xl ring-1 ring-emerald-400/15 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)] p-6 sm:p-8 min-h-[420px]">
          {step === 0 && (
            <div>
              <div className="flex items-center gap-4">
                <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-emerald-400 to-amber-400 grid place-items-center font-display text-xl font-black text-emerald-950 shadow-[0_0_30px_rgba(16,185,129,0.5)]">
                  {initials}
                </div>
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold">Welcome to DreamX</h1>
                  <p className="text-sm text-emerald-200/70 mt-1">Where every spin pays in green. Let's set you up.</p>
                </div>
              </div>
              <div className="mt-8 space-y-2">
                <Label htmlFor="fullName" className="text-xs uppercase tracking-wider text-emerald-200/60">Display name</Label>
                <Input
                  id="fullName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value.slice(0, 80))}
                  placeholder="Alex Carter"
                  className="bg-emerald-950/60 border-emerald-400/20 text-white focus-visible:ring-emerald-400"
                  autoFocus
                />
                <p className="text-[11px] text-emerald-200/50">This appears on the leaderboard and in chat.</p>
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <h2 className="font-display text-2xl font-bold">Pick your default currency</h2>
              <p className="text-sm text-emerald-200/70 mt-1">We'll show balances and odds in this asset. Change it anytime.</p>
              <div className="mt-6 grid grid-cols-2 gap-3">
                {CURRENCIES.map(({ code, label, icon: Icon, hint }) => {
                  const selected = currency === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setCurrency(code)}
                      className={`relative text-left rounded-2xl p-4 ring-1 transition-all ${
                        selected
                          ? "bg-emerald-500/15 ring-emerald-400 shadow-[0_0_18px_rgba(16,185,129,0.45)]"
                          : "bg-emerald-950/40 ring-emerald-400/10 hover:ring-emerald-400/40"
                      }`}
                    >
                      {selected && <Check className="absolute top-2 right-2 h-4 w-4 text-emerald-400" />}
                      <Icon className={`h-6 w-6 ${selected ? "text-emerald-400" : "text-emerald-200/60"}`} />
                      <div className="mt-2 font-display font-bold">{code}</div>
                      <div className="text-[11px] text-emerald-200/70">{label}</div>
                      <div className="text-[10px] text-emerald-200/40 mt-1">{hint}</div>
                    </button>
                  );
                })}
              </div>
              <div className="mt-6 p-3 rounded-xl bg-amber-400/10 ring-1 ring-amber-400/40 flex items-start gap-2">
                <Gift className="h-4 w-4 text-amber-300 mt-0.5" />
                <p className="text-xs text-white/90">
                  Make your first deposit after onboarding to unlock a <b className="text-amber-300">100% match bonus</b> up to $500.
                </p>
              </div>
            </div>
          )}

          {step === 2 && (
            <div>
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 rounded-full bg-emerald-500/15 ring-1 ring-emerald-400/40 grid place-items-center">
                  <ShieldCheck className="h-6 w-6 text-emerald-400" />
                </div>
                <div>
                  <h2 className="font-display text-2xl font-bold">PIN Setup</h2>
                  <p className="text-sm text-emerald-200/70 mt-0.5">Set a 4-digit PIN required for every withdrawal.</p>
                </div>
              </div>
              <ul className="mt-6 space-y-2 text-sm text-white/90">
                {["Required for all withdrawals","Stops anyone with your password","Can be reset via your email"].map((t) => (
                  <li key={t} className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-400 shrink-0" /> {t}
                  </li>
                ))}
              </ul>
              <div className="mt-6 flex flex-col items-stretch gap-3">
                <PinSetup />
                <p className="text-[11px] text-emerald-200/60 text-center">You can also set this up later from Profile → Security.</p>
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <h2 className="font-display text-2xl font-bold">Quick tour</h2>
              <p className="text-sm text-emerald-200/70 mt-1">Here's what's waiting on your dashboard.</p>
              <div className="mt-6 rounded-2xl bg-gradient-to-br from-emerald-500/15 to-amber-400/10 ring-1 ring-emerald-400/20 p-6 min-h-[180px]">
                {(() => {
                  const t = TOUR[tourIdx];
                  const Icon = t.icon;
                  return (
                    <div>
                      <Icon className="h-8 w-8 text-emerald-400" />
                      <h3 className="mt-3 font-display text-xl font-bold">{t.title}</h3>
                      <p className="text-sm text-emerald-200/80 mt-2">{t.body}</p>
                    </div>
                  );
                })()}
              </div>
              <div className="mt-4 flex items-center justify-center gap-1.5">
                {TOUR.map((_, i) => (
                  <button
                    key={i}
                    onClick={() => setTourIdx(i)}
                    className={`h-1.5 rounded-full transition-all ${i === tourIdx ? "w-6 bg-emerald-400" : "w-1.5 bg-white/20"}`}
                    aria-label={`Tour slide ${i + 1}`}
                  />
                ))}
              </div>
              {tourIdx < TOUR.length - 1 && (
                <div className="mt-3 text-center">
                  <button onClick={() => setTourIdx(tourIdx + 1)} className="text-xs text-emerald-300 hover:underline">
                    Next tip →
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-between">
          <DtxButton
            variant="ghost"
            disabled={step === 0 || saving}
            onClick={() => setStep(Math.max(0, step - 1))}
          >
            <ArrowLeft className="h-4 w-4 mr-1" /> Back
          </DtxButton>
          <DtxButton
            variant="primary"
            onClick={goNext}
            disabled={saving}
            loading={saving}
          >
            {step === STEPS.length - 1 ? (
              <>Enter Dashboard <ArrowRight className="h-4 w-4 ml-1" /></>
            ) : (
              <>Continue <ArrowRight className="h-4 w-4 ml-1" /></>
            )}
          </DtxButton>
        </div>
      </div>
    </div>
  );
}
