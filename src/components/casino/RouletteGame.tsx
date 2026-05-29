import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { CircleDot } from "lucide-react";
import { playWin, playLoss } from "@/lib/sounds";

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

type BetChoice =
  | { type: "color"; value: "red" | "black" | "green"; label: string; mult: string }
  | { type: "even" | "odd" | "low" | "high"; value: string; label: string; mult: string };

const CHOICES: BetChoice[] = [
  { type: "color", value: "red", label: "Red", mult: "1.92x" },
  { type: "color", value: "black", label: "Black", mult: "1.92x" },
  { type: "color", value: "green", label: "Green (0)", mult: "14x" },
  { type: "even", value: "even", label: "Even", mult: "1.92x" },
  { type: "odd", value: "odd", label: "Odd", mult: "1.92x" },
  { type: "low", value: "low", label: "1–18", mult: "1.92x" },
  { type: "high", value: "high", label: "19–36", mult: "1.92x" },
];

export default function RouletteGame() {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [choice, setChoice] = useState<BetChoice>(CHOICES[0]);
  const [last, setLast] = useState<{ number: number; color: string } | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [lastWin, setLastWin] = useState<boolean | null>(null);
  const [winAmount, setWinAmount] = useState<number | null>(null);
  const [outcomeKey, setOutcomeKey] = useState(0);
  const [idleNum, setIdleNum] = useState(0);
  const [history, setHistory] = useState<{ number: number; color: string }[]>([]);

  useEffect(() => { fetchBalance(); }, [fetchBalance]);

  // Cinematic idle: keep cycling roulette numbers between spins
  useEffect(() => {
    if (spinning) return;
    const id = setInterval(() => {
      setIdleNum(Math.floor(Math.random() * 37));
    }, 900);
    return () => clearInterval(id);
  }, [spinning]);

  useEffect(() => {
    if (last) setHistory((h) => [last, ...h].slice(0, 8));
  }, [last]);

  const numColor = (n: number) => (n === 0 ? "green" : RED.has(n) ? "red" : "black");

  const handleSpin = async () => {
    setSpinning(true);
    try {
      const res = await placeBet("roulette", parseFloat(betAmount), { bet_type: choice.type, bet_value: choice.value });
      setTimeout(() => {
        if (res?.success) {
          setLast({ number: res.result.number, color: res.result.color });
          if (res.is_win) { playWin(); toast.success(`${res.result.number} ${res.result.color} — Won ${res.payout.toFixed(2)} USDT!`); setLastWin(true); setWinAmount(res.payout); }
          else { playLoss(); toast.error(`${res.result.number} ${res.result.color} — No win`); setLastWin(false); setWinAmount(null); }
          setOutcomeKey((k) => k + 1);
        }
        setSpinning(false);
      }, 1000);
    } catch (e: any) { toast.error(e.message); setSpinning(false); }
  };

  const colorClass = (c: string) =>
    c === "red" ? "bg-red-600 text-white" : c === "black" ? "bg-zinc-900 text-white border border-dtx-border" : "bg-emerald-600 text-white";

  return (
    <div
      key={`roul-${outcomeKey}`}
      data-result={lastWin === null ? undefined : lastWin ? "win" : "loss"}
      className="dtx-luxury-card rounded-2xl overflow-hidden"
    >
      <div className="flex items-center gap-3 p-5 border-b border-dtx-border">
        <CircleDot className="h-5 w-5 text-dtx-mint" />
        <h2 className="font-display font-bold text-dtx-text">Roulette</h2>
      </div>
      <div className="p-5 space-y-5">
        <div className="bg-dtx-bg/50 rounded-xl p-6 ring-1 ring-dtx-border grid place-items-center min-h-[140px] gap-3">
          {spinning ? (
            <div className="text-4xl animate-spin">🎡</div>
          ) : last ? (
            <div className={`h-20 w-20 rounded-full grid place-items-center text-3xl font-bold ${colorClass(last.color)} animate-scale-in shadow-[0_0_24px_hsl(var(--casino-neon)/0.4)]`}>
              {last.number}
            </div>
          ) : (
            <div key={`idle-${idleNum}`} className={`h-20 w-20 rounded-full grid place-items-center text-3xl font-bold ${colorClass(numColor(idleNum))} animate-scale-in opacity-80`}>
              {idleNum}
            </div>
          )}
          {(history.length > 0 || !last) && (
            <div className="flex gap-1.5 flex-wrap justify-center">
              {history.length > 0 ? history.map((h, i) => (
                <div key={i} className={`h-6 w-6 rounded-full grid place-items-center text-[10px] font-bold ${colorClass(h.color)}`}>
                  {h.number}
                </div>
              )) : (
                <div className="text-[10px] uppercase tracking-widest text-dtx-muted">Live · place a bet to spin</div>
              )}
            </div>
          )}
        </div>
        {winAmount !== null && lastWin && (
          <div className="text-center">
            <span className="win-pop text-2xl font-extrabold tabular-nums">+{winAmount.toFixed(2)} USDT</span>
          </div>
        )}
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {CHOICES.map((c) => (
            <button key={`${c.type}:${c.value}`} onClick={() => setChoice(c)} disabled={spinning}
              className={`py-2.5 rounded-lg text-xs font-semibold transition-all ${
                choice.type === c.type && choice.value === c.value
                  ? "bg-dtx-mint text-dtx-bg ring-2 ring-dtx-mint-bright"
                  : "bg-dtx-panel-2 text-dtx-text hover:bg-dtx-panel border border-dtx-border"
              }`}>
              <div>{c.label}</div>
              <div className="text-[10px] opacity-70">{c.mult}</div>
            </button>
          ))}
        </div>
        <QuickBetChips value={betAmount} onChange={setBetAmount} disabled={spinning} />
        <Input type="number" value={betAmount} onChange={(e) => setBetAmount(e.target.value)} min={0.1} step={0.1}
          className="bg-dtx-panel-2 border-dtx-border text-dtx-text" disabled={spinning} />
        <Button onClick={handleSpin} disabled={loading || spinning} className="juicy-btn w-full bg-dtx-mint text-dtx-bg hover:bg-dtx-mint-bright h-11 font-semibold">
          {spinning ? "Spinning..." : `Spin — ${betAmount} USDT`}
        </Button>
      </div>
    </div>
  );
}
