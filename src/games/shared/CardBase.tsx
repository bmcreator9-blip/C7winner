import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { playWin, playLoss } from "@/lib/sounds";

// =========================================================================
// CardBase — shared UI for all card games (Teen Patti, Rummy, Blackjack,
// Baccarat, Dragon Tiger, Andar Bahar). Per-game theme accent + side options.
// =========================================================================

export type SideOption = { value: string; label: string; mult: string };

export interface CardTheme {
  name: string;
  icon: string;
  accent: string;       // primary glow color
  accent2: string;      // secondary
  felt: string;         // table background
  /** Visual layout for the dealt cards. */
  layout: "vs" | "row" | "split" | "joker";
  /** Optional side bets. If empty/undefined, no side buttons rendered. */
  sides?: SideOption[];
  defaultSide?: string;
}

const SUITS = ["♠", "♥", "♦", "♣"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function cardInfo(c: number) {
  const suit = SUITS[Math.floor(c / 13)];
  const rank = RANKS[c % 13];
  return { suit, rank, red: suit === "♥" || suit === "♦" };
}

function PlayingCard({ c, delay = 0, size = "md", flipped = false }: { c: number; delay?: number; size?: "sm" | "md" | "lg"; flipped?: boolean }) {
  const { suit, rank, red } = cardInfo(c);
  const dims = size === "lg" ? "w-16 h-24 text-xl" : size === "sm" ? "w-10 h-14 text-xs" : "w-12 h-18 text-base";
  return (
    <div
      className={`${dims} rounded-lg shadow-lg flex flex-col items-center justify-center font-bold animate-card-deal`}
      style={{
        background: flipped ? "linear-gradient(135deg, #1a1a1a, #333)" : "#fff",
        color: red ? "#dc2626" : "#0a0a0a",
        animationDelay: `${delay}ms`,
        border: "1px solid rgba(0,0,0,0.1)",
      }}
    >
      {!flipped && (
        <>
          <div className="leading-none">{rank}</div>
          <div className="leading-none">{suit}</div>
        </>
      )}
    </div>
  );
}

interface DealtResult {
  player?: number[];
  dealer?: number[];
  joker?: number;
  andar?: number[];
  bahar?: number[];
  dragon?: number;
  tiger?: number;
  outcome?: string;
  winner?: string;
  winning_side?: string;
  player_score?: number;
  dealer_score?: number;
  player_rank?: number;
  dealer_rank?: number;
}

interface Props {
  gameType: string;        // backend game_type
  theme: CardTheme;
}

const RANK_NAMES = ["High Card", "Pair", "Color", "Sequence", "Pure Seq", "Trail"];

export default function CardBase({ gameType, theme }: Props) {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [side, setSide] = useState(theme.defaultSide ?? theme.sides?.[0]?.value ?? "player");
  const [result, setResult] = useState<DealtResult | null>(null);
  const [dealing, setDealing] = useState(false);
  const [lastWin, setLastWin] = useState<boolean | null>(null);
  const [winAmount, setWinAmount] = useState<number | null>(null);
  const [animKey, setAnimKey] = useState(0);

  useEffect(() => { fetchBalance(); }, [fetchBalance]);

  const handleDeal = async () => {
    const amt = parseFloat(betAmount);
    if (!Number.isFinite(amt) || amt <= 0) { toast.error("Enter a valid bet"); return; }
    setDealing(true);
    setResult(null);
    setLastWin(null);
    setWinAmount(null);
    try {
      const params: Record<string, unknown> = {};
      if (theme.sides && theme.sides.length > 0) params.side = side;
      const res = await placeBet(gameType, amt, params);
      // Small delay for dealing animation
      await new Promise((r) => setTimeout(r, 700));
      if (res?.success) {
        setResult(res.result as DealtResult);
        setAnimKey((k) => k + 1);
        if (res.is_win) {
          playWin();
          toast.success(`Won ${res.payout.toFixed(2)} USDT!`);
          setLastWin(true);
          setWinAmount(res.payout);
        } else {
          playLoss();
          setLastWin(false);
        }
      }
    } catch (e: any) {
      // toast already shown in hook
    } finally {
      setDealing(false);
    }
  };

  const winnerLabel = useMemo(() => {
    if (!result) return null;
    if (result.outcome) return result.outcome.toUpperCase();
    if (result.winner) return `${result.winner.toUpperCase()} WINS`;
    if (result.winning_side) return `${result.winning_side.toUpperCase()} WINS`;
    return null;
  }, [result]);

  return (
    <div
      className="rounded-2xl overflow-hidden"
      style={{
        background: theme.felt,
        border: `1px solid ${theme.accent}33`,
        boxShadow: `0 0 32px ${theme.accent}22, inset 0 0 64px rgba(0,0,0,0.4)`,
      }}
    >
      {/* Title strip */}
      <div
        className="flex items-center gap-2 px-4 py-3"
        style={{ borderBottom: `1px solid ${theme.accent}33`, background: `linear-gradient(90deg, ${theme.accent}11, transparent)` }}
      >
        <span className="text-xl" style={{ filter: `drop-shadow(0 0 8px ${theme.accent})` }}>{theme.icon}</span>
        <h2 className="font-bold tracking-wider text-sm" style={{ color: theme.accent }}>{theme.name.toUpperCase()}</h2>
        <span className="ml-auto text-[9px] tracking-[2px]" style={{ color: theme.accent2 }}>PROVABLY FAIR</span>
      </div>

      {/* Felt table */}
      <div className="p-5 min-h-[260px] relative" key={animKey}>
        {/* Dealing skeleton */}
        {dealing && !result && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="text-[10px] tracking-[4px] animate-pulse" style={{ color: theme.accent }}>DEALING...</div>
          </div>
        )}

        {result && theme.layout === "vs" && (
          <div className="grid grid-cols-2 gap-4">
            <LabelCol label="DEALER" accent={theme.accent2}>
              <div className="flex gap-1.5 flex-wrap">
                {(result.dealer ?? []).map((c, i) => <PlayingCard key={i} c={c} delay={i * 120} />)}
              </div>
              {result.dealer_score !== undefined && <Score n={result.dealer_score} accent={theme.accent2} />}
              {result.dealer_rank !== undefined && <Score n={result.dealer_rank} accent={theme.accent2} label={RANK_NAMES[result.dealer_rank]} />}
            </LabelCol>
            <LabelCol label="YOU" accent={theme.accent}>
              <div className="flex gap-1.5 flex-wrap">
                {(result.player ?? []).map((c, i) => <PlayingCard key={i} c={c} delay={i * 120 + 60} />)}
              </div>
              {result.player_score !== undefined && <Score n={result.player_score} accent={theme.accent} />}
              {result.player_rank !== undefined && <Score n={result.player_rank} accent={theme.accent} label={RANK_NAMES[result.player_rank]} />}
            </LabelCol>
          </div>
        )}

        {result && theme.layout === "split" && (
          <div className="flex items-center justify-around gap-4">
            <SideCard label="DRAGON" card={result.dragon!} accent="#ff4444" winner={result.winner === "dragon"} />
            <div className="text-2xl font-black" style={{ color: theme.accent }}>VS</div>
            <SideCard label="TIGER" card={result.tiger!} accent="#ff8800" winner={result.winner === "tiger"} />
          </div>
        )}

        {result && theme.layout === "joker" && (
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-1">
              <div className="text-[9px] tracking-[3px]" style={{ color: theme.accent }}>JOKER</div>
              <PlayingCard c={result.joker!} size="lg" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <LabelCol label="ANDAR" accent={result.winning_side === "andar" ? theme.accent : "#888"}>
                <div className="flex gap-1 flex-wrap">
                  {(result.andar ?? []).slice(-8).map((c, i) => <PlayingCard key={i} c={c} delay={i * 80} size="sm" />)}
                </div>
              </LabelCol>
              <LabelCol label="BAHAR" accent={result.winning_side === "bahar" ? theme.accent : "#888"}>
                <div className="flex gap-1 flex-wrap">
                  {(result.bahar ?? []).slice(-8).map((c, i) => <PlayingCard key={i} c={c} delay={i * 80 + 40} size="sm" />)}
                </div>
              </LabelCol>
            </div>
          </div>
        )}

        {/* Winner banner */}
        {winnerLabel && (
          <div
            className="mt-4 text-center py-2 rounded-lg animate-fade-in"
            style={{
              background: lastWin ? `${theme.accent}22` : "rgba(255,255,255,0.04)",
              border: `1px solid ${lastWin ? theme.accent : "#444"}`,
            }}
          >
            <span className="font-extrabold text-sm tracking-wider" style={{ color: lastWin ? theme.accent : "#aaa" }}>
              {winnerLabel}
            </span>
            {winAmount !== null && lastWin && (
              <div className="mt-1 text-xl font-black tabular-nums" style={{ color: theme.accent, textShadow: `0 0 12px ${theme.accent}` }}>
                +{winAmount.toFixed(2)} USDT
              </div>
            )}
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="px-4 pb-5 space-y-3" style={{ borderTop: `1px solid ${theme.accent}22` }}>
        {theme.sides && theme.sides.length > 0 && (
          <div className={`grid gap-2 pt-4`} style={{ gridTemplateColumns: `repeat(${theme.sides.length}, 1fr)` }}>
            {theme.sides.map((s) => {
              const active = side === s.value;
              return (
                <button
                  key={s.value}
                  onClick={() => setSide(s.value)}
                  disabled={dealing}
                  className="py-2.5 rounded-lg text-xs font-bold transition-all"
                  style={{
                    background: active ? theme.accent : "rgba(255,255,255,0.04)",
                    color: active ? "#0a0a0a" : "#ccc",
                    border: `1px solid ${active ? theme.accent : "rgba(255,255,255,0.1)"}`,
                    boxShadow: active ? `0 0 16px ${theme.accent}66` : "none",
                  }}
                >
                  <div>{s.label}</div>
                  <div className="text-[10px] opacity-70 mt-0.5">{s.mult}</div>
                </button>
              );
            })}
          </div>
        )}

        <QuickBetChips value={betAmount} onChange={setBetAmount} disabled={dealing} />
        <Input
          type="number"
          value={betAmount}
          onChange={(e) => setBetAmount(e.target.value)}
          min={0.1}
          step={0.1}
          disabled={dealing}
          style={{ background: "rgba(0,0,0,0.4)", borderColor: `${theme.accent}44`, color: "#fff" }}
        />
        <Button
          onClick={handleDeal}
          disabled={loading || dealing}
          className="w-full h-12 font-extrabold tracking-wider text-base"
          style={{
            background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})`,
            color: "#0a0a0a",
            boxShadow: `0 0 24px ${theme.accent}66`,
          }}
        >
          {dealing ? "DEALING..." : `DEAL · ${betAmount} USDT`}
        </Button>
      </div>

      <style>{`
        @keyframes card-deal {
          0% { transform: translateY(-40px) rotateY(180deg) scale(0.8); opacity: 0; }
          60% { transform: translateY(0) rotateY(0deg) scale(1.05); opacity: 1; }
          100% { transform: translateY(0) rotateY(0deg) scale(1); opacity: 1; }
        }
        .animate-card-deal { animation: card-deal 0.5s ease-out backwards; }
      `}</style>
    </div>
  );
}

function LabelCol({ label, accent, children }: { label: string; accent: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[9px] tracking-[3px] mb-2" style={{ color: accent }}>{label}</div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function Score({ n, accent, label }: { n: number; accent: string; label?: string }) {
  return (
    <div className="text-[10px] tracking-wider font-mono" style={{ color: accent }}>
      {label ?? "SCORE"} · <span className="font-bold">{label ? label : n}</span>
    </div>
  );
}

function SideCard({ label, card, accent, winner }: { label: string; card: number; accent: string; winner: boolean }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="text-[10px] tracking-[3px] font-bold" style={{ color: accent }}>{label}</div>
      <div style={{ filter: winner ? `drop-shadow(0 0 12px ${accent})` : "none" }}>
        <PlayingCard c={card} size="lg" />
      </div>
      {winner && <div className="text-[10px] font-extrabold animate-pulse" style={{ color: accent }}>WINNER</div>}
    </div>
  );
}
