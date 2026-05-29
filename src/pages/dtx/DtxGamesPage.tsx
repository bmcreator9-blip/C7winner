import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, Users, Gamepad2 } from "lucide-react";
import { useDtxBalance } from "@/hooks/useDtxBalance";
import { useDtxStore } from "@/store/dtxStore";
import { GAMES, type Game, type GameSection } from "@/config/games";
import { PageShell, CompactHeader, SegmentedTabs, EmptyState } from "@/components/dtx/shell";

type Cat = "all" | GameSection;

const CATEGORIES: { id: Cat; label: string }[] = [
  { id: "all", label: "All" },
  { id: "spribe", label: "Crash" },
  { id: "slots", label: "Slots" },
  { id: "live", label: "Live" },
  { id: "indian", label: "Indian" },
  { id: "sports", label: "Sports" },
  { id: "fishing", label: "Fishing" },
];

function GameCard({ g }: { g: Game }) {
  const navigate = useNavigate();
  return (
    <button
      onClick={() => navigate(g.route)}
      className="relative aspect-[4/5] rounded-2xl overflow-hidden text-left transition-transform active:scale-95 hover:translate-y-[-2px]"
      style={{
        background: `linear-gradient(160deg, ${g.color}40 0%, hsl(var(--dtx-panel)) 100%)`,
        border: "1px solid hsl(var(--dtx-border) / 0.25)",
        boxShadow: `inset 0 1px 0 ${g.color}55, 0 6px 18px rgba(0,0,0,0.4)`,
      }}
    >
      <div className="absolute inset-0 flex items-center justify-center text-6xl"
        style={{ filter: `drop-shadow(0 6px 18px ${g.color}cc)` }}>
        {g.icon}
      </div>
      <div className="absolute inset-x-0 bottom-0 p-2.5"
        style={{ background: "linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.8) 100%)" }}>
        <div className="text-sm font-black truncate" style={{ fontFamily: "Syne, sans-serif" }}>
          {g.name}
        </div>
        <div className="flex items-center gap-1 text-[10px] text-white/60 mt-0.5">
          <Users className="h-2.5 w-2.5" />
          <span className="tabular-nums">{g.players.toLocaleString()}</span>
          <span className="ml-auto inline-flex items-center gap-1 text-[9px] text-emerald-300">
            <span className="w-1 h-1 rounded-full bg-emerald-400 animate-pulse" /> LIVE
          </span>
        </div>
      </div>
      {g.badge && (
        <div
          className="absolute top-2 right-2 px-1.5 py-0.5 rounded text-[9px] font-black tracking-wider"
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

export default function DtxGamesPage() {
  useDtxBalance();
  const balance = useDtxStore((s) => s.balance);
  const [cat, setCat] = useState<Cat>("all");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: GAMES.length };
    for (const g of GAMES) c[g.section] = (c[g.section] ?? 0) + 1;
    return c;
  }, []);

  const tabs: { id: Cat; label: string; count: number }[] =
    CATEGORIES.map((t) => ({ ...t, count: counts[t.id] ?? 0 }));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GAMES.filter((g) => (cat === "all" || g.section === cat) && (!q || g.name.toLowerCase().includes(q)));
  }, [cat, query]);

  return (
    <PageShell>
      <CompactHeader title="Games" subtitle={`${filtered.length} of ${GAMES.length} games`} balance={balance} backTo={null} />

      <div className="px-4 pt-3 pb-2">
        <div
          className="flex items-center gap-2 px-3 py-2.5 rounded-xl"
          style={{ background: "hsl(var(--dtx-panel) / 0.6)", border: "1px solid hsl(var(--dtx-border) / 0.2)" }}
        >
          <Search className="h-4 w-4 text-dtx-muted shrink-0" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search games…"
            className="flex-1 bg-transparent outline-none text-sm placeholder:text-dtx-muted"
          />
          {query && (
            <button onClick={() => setQuery("")} className="text-xs text-dtx-muted hover:text-white">
              Clear
            </button>
          )}
        </div>
      </div>

      <SegmentedTabs<Cat> tabs={tabs} value={cat} onChange={setCat} />

      <div className="px-4 pt-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
        {filtered.map((g) => <GameCard key={g.id} g={g} />)}
      </div>

      {filtered.length === 0 && (
        <EmptyState
          icon={<Gamepad2 className="h-6 w-6" style={{ color: "hsl(var(--dtx-mint))" }} />}
          title="No games match"
          description="Try a different category or clear the search."
          ctaLabel="Show all"
          onCta={() => { setCat("all"); setQuery(""); }}
        />
      )}
      <div className="h-6" />
    </PageShell>
  );
}
