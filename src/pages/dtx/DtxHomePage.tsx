import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Trophy, Zap, Flame, Sparkles, Gift, ChevronRight, Users, TrendingUp } from "lucide-react";
import { useDtxBalance } from "@/hooks/useDtxBalance";
import { useDtxStore } from "@/store/dtxStore";
import { GAMES, type Game } from "@/config/games";
import { PageShell, HeroBand, SectionTitle, Card } from "@/components/dtx/shell";

function GameTile({ g, size = "md" }: { g: Game; size?: "sm" | "md" | "lg" }) {
  const navigate = useNavigate();
  const dims =
    size === "lg" ? "w-[180px] h-[124px]" :
    size === "sm" ? "w-[108px] h-[100px]" :
    "w-[140px] h-[112px]";
  return (
    <button
      onClick={() => navigate(g.route)}
      className={`relative shrink-0 ${dims} rounded-2xl overflow-hidden text-left transition-transform active:scale-95`}
      style={{
        background: `linear-gradient(160deg, ${g.color}33 0%, hsl(var(--dtx-panel)) 100%)`,
        border: "1px solid hsl(var(--dtx-border) / 0.25)",
        boxShadow: `inset 0 1px 0 ${g.color}55, 0 4px 16px rgba(0,0,0,0.4)`,
      }}
    >
      <div className="absolute inset-0 flex items-center justify-center text-5xl opacity-90"
        style={{ filter: `drop-shadow(0 4px 12px ${g.color}aa)` }}>
        {g.icon}
      </div>
      <div className="absolute inset-x-0 bottom-0 p-2"
        style={{ background: "linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.75) 100%)" }}>
        <div className="text-xs font-black truncate" style={{ fontFamily: "Syne, sans-serif" }}>
          {g.name}
        </div>
        <div className="flex items-center gap-1 text-[9px] text-white/60 mt-0.5">
          <Users className="h-2.5 w-2.5" />
          <span className="tabular-nums">{g.players.toLocaleString()}</span>
        </div>
      </div>
      {g.badge && (
        <div
          className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded text-[8px] font-black tracking-wider"
          style={{
            background: g.badge === "LIVE" ? "hsl(var(--dtx-loss))" : g.badge === "HOT" ? "hsl(var(--dtx-orange))" : "hsl(var(--dtx-mint))",
            color: g.badge === "LIVE" ? "white" : "hsl(var(--dtx-bg))",
          }}
        >
          {g.badge}
        </div>
      )}
    </button>
  );
}

function Rail({ title, eyebrow, games, seeAllTo, size }: {
  title: string; eyebrow?: string; games: Game[]; seeAllTo?: string; size?: "sm" | "md" | "lg";
}) {
  if (games.length === 0) return null;
  return (
    <>
      <SectionTitle eyebrow={eyebrow} title={title} seeAllTo={seeAllTo} />
      <div className="flex gap-3 overflow-x-auto px-4 pb-1 no-scrollbar" style={{ scrollSnapType: "x mandatory" }}>
        {games.map((g) => (
          <div key={g.id} style={{ scrollSnapAlign: "start" }}>
            <GameTile g={g} size={size} />
          </div>
        ))}
      </div>
    </>
  );
}

export default function DtxHomePage() {
  useDtxBalance();
  const navigate = useNavigate();
  const balance = useDtxStore((s) => s.balance);

  const featured = useMemo(() => GAMES.filter((g) => g.badge === "HOT" || g.badge === "LIVE").slice(0, 8), []);
  const slots = useMemo(() => GAMES.filter((g) => g.section === "slots").slice(0, 10), []);
  const live = useMemo(() => GAMES.filter((g) => g.section === "live").slice(0, 10), []);
  const indian = useMemo(() => GAMES.filter((g) => g.section === "indian").slice(0, 10), []);
  const crash = useMemo(() => GAMES.filter((g) => g.section === "spribe").slice(0, 10), []);

  return (
    <PageShell>
      <HeroBand
        eyebrow="C7 Casino"
        title="Welcome back"
        subtitle="Pick a game. Hit a streak. Cash out."
        balance={balance}
        ctaLabel="Deposit"
        ctaTo="/dtx/deposit"
        secondaryLabel="Play"
        secondaryTo="/dtx/games"
        metrics={[
          { label: "Online", value: "12.4K", tone: "mint" },
          { label: "Jackpot", value: "$48.2K", tone: "gold" },
          { label: "RTP", value: "98.2%", tone: "default" },
        ]}
      />

      {/* Quick actions */}
      <div className="grid grid-cols-3 gap-3 px-4 mt-4">
        {[
          { icon: <Gift className="h-5 w-5" />, label: "Bonuses", to: "/dtx/promotions" },
          { icon: <Trophy className="h-5 w-5" />, label: "VIP", to: "/dtx/vip" },
          { icon: <Sparkles className="h-5 w-5" />, label: "Refer", to: "/dtx/refer" },
        ].map((q) => (
          <Card key={q.label} onClick={() => navigate(q.to)} className="flex flex-col items-center gap-1.5 py-3">
            <div style={{ color: "hsl(var(--dtx-mint))" }}>{q.icon}</div>
            <div className="text-[11px] font-bold uppercase tracking-wider">{q.label}</div>
          </Card>
        ))}
      </div>

      <Rail eyebrow="Hot Right Now" title="Featured" games={featured} seeAllTo="/dtx/games" size="lg" />
      <Rail eyebrow="Spribe" title="Crash & Skill" games={crash} seeAllTo="/dtx/games" />
      <Rail eyebrow="Live Dealers" title="Live Casino" games={live} seeAllTo="/dtx/games" />
      <Rail eyebrow="Indian Favourites" title="Card & Table" games={indian} seeAllTo="/dtx/games" />
      <Rail eyebrow="Slots" title="Top Slots" games={slots} seeAllTo="/dtx/games" />

      {/* Promo teaser */}
      <SectionTitle eyebrow="Promotions" title="This week" seeAllTo="/dtx/promotions" />
      <div className="px-4 pb-4">
        <Card glow="gold" onClick={() => navigate("/dtx/promotions")} className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl flex items-center justify-center text-2xl shrink-0"
            style={{ background: "hsl(var(--dtx-gold) / 0.15)", border: "1px solid hsl(var(--dtx-gold) / 0.35)" }}>
            🎁
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-black truncate" style={{ fontFamily: "Syne, sans-serif" }}>
              100% Welcome Bonus
            </div>
            <div className="text-[11px] text-dtx-muted truncate mt-0.5">
              Match your first deposit up to $500. 20× wagering.
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-dtx-muted shrink-0" />
        </Card>
      </div>

      {/* Leaderboard preview */}
      <SectionTitle eyebrow="Top Players" title="Leaderboard" seeAllTo="/dtx/leaderboard" />
      <div className="px-4 pb-2 space-y-2">
        {[
          { rank: 1, name: "BigBaller", wagered: 184_320, icon: "🥇" },
          { rank: 2, name: "MintShark", wagered: 142_104, icon: "🥈" },
          { rank: 3, name: "VaultKing", wagered: 98_762, icon: "🥉" },
        ].map((p) => (
          <Card key={p.rank} className="flex items-center gap-3 py-3">
            <div className="text-xl">{p.icon}</div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold truncate">{p.name}</div>
              <div className="text-[10px] text-dtx-muted">Rank #{p.rank}</div>
            </div>
            <div className="text-right">
              <div className="text-[10px] text-dtx-muted uppercase tracking-wider">Wagered</div>
              <div className="text-sm font-black tabular-nums"
                style={{ fontFamily: "Space Mono, monospace", color: "hsl(var(--dtx-gold))" }}>
                ${p.wagered.toLocaleString()}
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Trust strip */}
      <div className="flex items-center justify-center gap-4 px-4 py-6 text-[10px] text-dtx-muted">
        <span className="flex items-center gap-1"><Zap className="h-3 w-3" /> Instant Payouts</span>
        <span className="flex items-center gap-1"><TrendingUp className="h-3 w-3" /> Provably Fair</span>
        <span className="flex items-center gap-1"><Flame className="h-3 w-3" /> 24/7 Live</span>
      </div>
    </PageShell>
  );
}
