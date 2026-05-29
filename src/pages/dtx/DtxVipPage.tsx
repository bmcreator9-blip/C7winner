import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Crown, Sparkles, Gift, Headphones, Zap, Star, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface Tier {
  key: string;
  label: string;
  min: number;
  color: string;
  ring: string;
  badge: string;
  perks: string[];
}

const TIERS: Tier[] = [
  { key: "bronze",   label: "Bronze",   min: 0,       color: "from-amber-700/30 to-amber-900/10", ring: "ring-amber-700/40",   badge: "text-amber-300",    perks: ["Welcome bonus", "Standard support", "Daily wheel spin"] },
  { key: "silver",   label: "Silver",   min: 1000,    color: "from-slate-400/30 to-slate-700/10", ring: "ring-slate-300/40",   badge: "text-slate-200",    perks: ["3% cashback weekly", "Priority withdrawals", "Birthday bonus"] },
  { key: "gold",     label: "Gold",     min: 10000,   color: "from-dtx-gold/30 to-amber-900/10",  ring: "ring-dtx-gold/50",    badge: "text-dtx-gold",     perks: ["5% cashback weekly", "Free spins drops", "Personal account manager"] },
  { key: "platinum", label: "Platinum", min: 50000,   color: "from-cyan-400/25 to-indigo-900/10", ring: "ring-cyan-300/40",    badge: "text-cyan-200",     perks: ["7% cashback weekly", "Exclusive tournaments", "Faster KYC-free withdrawals"] },
  { key: "diamond",  label: "Diamond",  min: 250000,  color: "from-fuchsia-400/30 to-purple-900/10", ring: "ring-fuchsia-300/40", badge: "text-fuchsia-200", perks: ["10% cashback weekly", "Private high-roller tables", "24/7 VIP host", "Custom bonus offers"] },
];

function tierFor(wagered: number): Tier {
  let current = TIERS[0];
  for (const t of TIERS) if (wagered >= t.min) current = t;
  return current;
}
function nextTier(current: Tier): Tier | null {
  const idx = TIERS.findIndex((t) => t.key === current.key);
  return idx >= 0 && idx < TIERS.length - 1 ? TIERS[idx + 1] : null;
}

export default function DtxVipPage() {
  const [loading, setLoading] = useState(true);
  const [wagered, setWagered] = useState(0);
  const [bets, setBets] = useState(0);
  const [memberSince, setMemberSince] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) { setLoading(false); return; }
      const { data } = await supabase.rpc("get_user_vip_stats", { _user_id: auth.user.id });
      const row = (data as any[] | null)?.[0];
      if (row) {
        setWagered(Number(row.total_wagered ?? 0));
        setBets(Number(row.total_bets ?? 0));
        setMemberSince(row.member_since ?? null);
      }
      setLoading(false);
    })();
  }, []);

  const current = tierFor(wagered);
  const next = nextTier(current);
  const progress = next ? Math.min(100, ((wagered - current.min) / (next.min - current.min)) * 100) : 100;

  return (
    <div className="min-h-screen bg-dtx-bg text-dtx-text pb-20">
      <header className="sticky top-0 z-20 bg-dtx-bg/85 backdrop-blur border-b border-dtx-border/60">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
          <Link to="/dtx" className="p-2 -ml-2 hover:bg-white/5 rounded-md">
            <ArrowLeft className="h-4 w-4 text-dtx-muted" />
          </Link>
          <div className="flex-1">
            <h1 className="font-display text-lg font-bold leading-none flex items-center gap-2">
              <Crown className="h-4 w-4 text-dtx-gold" /> VIP Club
            </h1>
            <p className="text-[11px] text-dtx-muted mt-0.5">Climb the tiers — unlock richer rewards</p>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-4 space-y-4">
        {loading ? (
          <div className="py-16 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-dtx-muted" /></div>
        ) : (
          <>
            <section className={`rounded-2xl p-5 bg-gradient-to-br ${current.color} ring-1 ${current.ring}`}>
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[11px] uppercase tracking-widest text-white/60">Your tier</div>
                  <div className={`font-display text-3xl font-black ${current.badge} flex items-center gap-2 mt-1`}>
                    <Sparkles className="h-6 w-6" /> {current.label}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-white/60">Total wagered</div>
                  <div className="font-mono tabular-nums text-2xl text-white">${wagered.toFixed(2)}</div>
                </div>
              </div>

              {next ? (
                <div className="mt-5">
                  <div className="flex justify-between text-[11px] text-white/70 mb-1.5">
                    <span>Progress to {next.label}</span>
                    <span className="font-mono">${(next.min - wagered).toFixed(0)} to go</span>
                  </div>
                  <div className="h-2 rounded-full bg-black/30 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-dtx-gold to-amber-300 transition-all"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              ) : (
                <div className="mt-5 text-[12px] text-white/80 inline-flex items-center gap-1.5">
                  <Crown className="h-3.5 w-3.5 text-dtx-gold" /> You've reached the top tier. Enjoy the throne.
                </div>
              )}

              <div className="mt-5 grid grid-cols-3 gap-3 text-center">
                <Stat label="Bets" value={bets.toString()} />
                <Stat label="Tier" value={current.label} />
                <Stat label="Since" value={memberSince ? new Date(memberSince).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : "—"} />
              </div>
            </section>

            <section>
              <h2 className="font-display text-sm uppercase tracking-widest text-dtx-muted mb-3 px-1">All Tiers</h2>
              <ul className="space-y-2">
                {TIERS.map((t) => {
                  const reached = wagered >= t.min;
                  const isCurrent = t.key === current.key;
                  return (
                    <li
                      key={t.key}
                      className={`rounded-xl p-4 bg-gradient-to-br ${t.color} ring-1 ${t.ring} ${isCurrent ? "shadow-[0_0_24px_rgba(255,184,0,0.15)]" : ""} ${!reached ? "opacity-60" : ""}`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className={`font-display text-lg font-bold ${t.badge} flex items-center gap-2`}>
                          {reached ? <Star className="h-4 w-4" /> : <Zap className="h-4 w-4" />}
                          {t.label}
                          {isCurrent && <span className="text-[10px] uppercase bg-dtx-gold/20 text-dtx-gold px-1.5 py-0.5 rounded ring-1 ring-dtx-gold/40">Current</span>}
                        </div>
                        <div className="text-[11px] text-white/60 font-mono">${t.min.toLocaleString()}+</div>
                      </div>
                      <ul className="space-y-1 text-[12px] text-white/80">
                        {t.perks.map((p) => (
                          <li key={p} className="flex items-center gap-1.5">
                            <Gift className="h-3 w-3 text-dtx-gold" /> {p}
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            </section>

            <div className="rounded-xl p-4 bg-white/[0.03] ring-1 ring-white/10 flex items-center gap-3">
              <Headphones className="h-5 w-5 text-dtx-gold flex-shrink-0" />
              <div className="text-[12px] text-white/70">
                Hit Gold or higher to unlock a dedicated VIP host. Get in touch via the chat once you qualify.
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-black/20 ring-1 ring-white/10 py-2">
      <div className="text-[10px] uppercase tracking-wider text-white/50">{label}</div>
      <div className="font-mono text-sm text-white mt-0.5">{value}</div>
    </div>
  );
}
