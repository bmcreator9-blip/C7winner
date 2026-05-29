import { useEffect } from "react";
import { X, Play, Sparkles, Users, TrendingUp, Award, Zap } from "lucide-react";
import type { Game } from "@/config/games";
import { prefetchGame } from "@/lib/prefetchGame";

const MINT = "#3dd9a6";
const ORANGE = "#ff8d2a";
const GOLD = "#ffcc00";
const PANEL = "#111111";
const BORDER = "#1f1f1f";
const TEXT_DIM = "#9aa0a6";

interface Props {
  game: Game | null;
  volatility: string;
  maxWin: string;
  heat: number;
  onClose: () => void;
  onPlay: (g: Game) => void;
}

// Deterministic mini-winners feed seeded by game id
function fakeWinners(g: Game) {
  const names = ["Raj***", "Arya***", "Ze***", "Vik***", "Kira***", "Sam***"];
  let h = 0;
  for (let i = 0; i < g.id.length; i++) h = (h * 31 + g.id.charCodeAt(i)) >>> 0;
  return Array.from({ length: 4 }).map((_, i) => {
    const seed = (h + i * 9301) >>> 0;
    const amt = 50 + ((seed % 950) | 0);
    const mult = (1.2 + ((seed >> 4) % 80) / 10).toFixed(2);
    return { name: names[(seed >> 2) % names.length], amount: amt, mult };
  });
}

export default function ArcadePopup({ game, volatility, maxWin, heat, onClose, onPlay }: Props) {
  useEffect(() => {
    if (!game) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [game, onClose]);

  if (!game) return null;
  const winners = fakeWinners(game);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
      style={{ background: "rgba(0,0,0,0.78)", backdropFilter: "blur(8px)" }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full sm:max-w-sm overflow-hidden rounded-t-3xl sm:rounded-3xl text-white animate-in slide-in-from-bottom duration-300"
        style={{
          background: `linear-gradient(180deg, ${game.color}1f 0%, #0a0a0a 35%, #0a0a0a 100%)`,
          border: `1px solid ${game.color}55`,
          boxShadow: `0 0 80px ${game.color}30, 0 30px 80px rgba(0,0,0,0.7)`,
        }}
      >
        {/* Glow ring decoration */}
        <div
          className="pointer-events-none absolute -top-24 left-1/2 h-48 w-48 -translate-x-1/2 rounded-full"
          style={{ background: `radial-gradient(circle, ${game.color}66, transparent 70%)` }}
        />

        {/* Close */}
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 z-10 grid h-9 w-9 place-items-center rounded-full transition-colors"
          style={{ background: "rgba(255,255,255,0.08)", border: `1px solid ${BORDER}` }}
        >
          <X className="h-4 w-4" />
        </button>

        {/* Drag handle (mobile) */}
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-white/15 sm:hidden" />

        {/* Hero artwork */}
        <div className="relative px-6 pt-6 pb-4 text-center">
          <div
            className="relative mx-auto flex h-[120px] w-[120px] items-center justify-center rounded-3xl"
            style={{
              background: `radial-gradient(circle at 30% 30%, ${game.color}88, ${game.color}22 60%, transparent)`,
              border: `1px solid ${game.color}aa`,
              boxShadow: `0 0 40px ${game.color}66, inset 0 0 30px ${game.color}33`,
            }}
          >
            <div
              className="text-[68px] motion-safe:animate-pulse"
              style={{ filter: `drop-shadow(0 0 20px ${game.color})` }}
            >
              {game.icon}
            </div>
            {game.badge && (
              <span
                className="absolute -right-2 -top-2 rounded-full px-2.5 py-1 text-[10px] font-black tracking-wider"
                style={{
                  background: game.badge === "LIVE" ? "#ff3344" : game.badge === "HOT" ? ORANGE : MINT,
                  color: game.badge === "NEW" ? "#062b1f" : "#000",
                  boxShadow: `0 0 14px ${game.badge === "LIVE" ? "#ff3344" : game.badge === "HOT" ? ORANGE : MINT}99`,
                }}
              >
                {game.badge}
              </span>
            )}
          </div>

          <h2
            className="mt-4 text-2xl font-black uppercase tracking-wide"
            style={{ fontFamily: "var(--font-display, Syne, sans-serif)" }}
          >
            {game.name}
          </h2>
          <div className="mt-1 flex items-center justify-center gap-1.5 text-[12px]" style={{ color: TEXT_DIM }}>
            <Users className="h-3.5 w-3.5" style={{ color: MINT }} />
            <span><span className="font-bold text-white">{game.players.toLocaleString()}</span> playing now</span>
            <span className="mx-1 h-1 w-1 rounded-full bg-white/30" />
            <span className="capitalize">{game.section}</span>
          </div>
        </div>

        {/* Stats row */}
        <div className="mx-4 grid grid-cols-3 gap-2">
          {[
            { icon: <TrendingUp className="h-3.5 w-3.5" />, label: "Volatility", value: volatility, color: MINT },
            { icon: <Award className="h-3.5 w-3.5" />, label: "Max Win", value: maxWin, color: GOLD },
            { icon: <Zap className="h-3.5 w-3.5" />, label: "Heat", value: "🔥".repeat(heat), color: ORANGE },
          ].map((s) => (
            <div
              key={s.label}
              className="rounded-2xl p-2.5 text-center"
              style={{ background: PANEL, border: `1px solid ${BORDER}` }}
            >
              <div className="flex items-center justify-center gap-1 text-[10px] uppercase tracking-wider" style={{ color: TEXT_DIM }}>
                <span style={{ color: s.color }}>{s.icon}</span>
                {s.label}
              </div>
              <div className="mt-1 text-[13px] font-extrabold" style={{ color: s.color }}>{s.value}</div>
            </div>
          ))}
        </div>

        {/* Recent winners */}
        <div className="mx-4 mt-3 rounded-2xl p-3" style={{ background: PANEL, border: `1px solid ${BORDER}` }}>
          <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: GOLD }}>
            <Sparkles className="h-3 w-3" /> Recent Wins
          </div>
          <div className="space-y-1.5">
            {winners.map((w, i) => (
              <div key={i} className="flex items-center justify-between text-[12px]">
                <span className="text-white/80">{w.name}</span>
                <span className="font-mono text-white/40">×{w.mult}</span>
                <span className="font-mono font-bold" style={{ color: MINT }}>+${w.amount}</span>
              </div>
            ))}
          </div>
        </div>

        {/* CTAs — sticky bottom, 60/40 split */}
        <div
          className="sticky bottom-0 px-4 py-4"
          style={{
            background: "linear-gradient(180deg, transparent, #0a0a0a 30%)",
            display: "flex",
            gap: "8px",
          }}
        >
          <button
            onPointerDown={() => prefetchGame(game.id)}
            onClick={() => onPlay(game)}
            className="rounded-full py-3 text-[14px] transition-transform active:scale-[0.97]"
            style={{
              flex: "0 0 60%",
              background: "linear-gradient(135deg, #3dd9a6, #ffcc00)",
              color: "#000",
              fontWeight: 900,
              boxShadow: "0 0 24px rgba(255,107,53,0.45)",
            }}
          >
            <span className="inline-flex items-center justify-center gap-1.5">
              <Play className="h-4 w-4 fill-current" /> Play Now
            </span>
          </button>
          <button
            onPointerDown={() => prefetchGame(game.id)}
            onClick={() => onPlay(game)}
            className="rounded-full py-3 text-[13px] font-bold transition-colors"
            style={{
              flex: "0 0 calc(40% - 8px)",
              background: "transparent",
              border: "1px solid rgba(255,107,53,0.4)",
              color: "#3dd9a6",
            }}
          >
            Try Demo
          </button>
        </div>

        <p className="pb-4 text-center text-[10px]" style={{ color: TEXT_DIM }}>
          18+ · Provably fair · Play responsibly
        </p>
      </div>
    </div>
  );
}
