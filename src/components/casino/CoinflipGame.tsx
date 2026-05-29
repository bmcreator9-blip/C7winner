import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import { useAutoBet } from "@/hooks/useAutoBet";
import AutoBetPanel from "@/components/casino/AutoBetPanel";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { Coins } from "lucide-react";
import { playCoinFlip, playWin, playLoss } from "@/lib/sounds";

function CoinSVG({ side, flipping, won }: { side: "heads" | "tails" | null; flipping: boolean; won: boolean | null }) {
  const isHeads = side === "heads";
  const showResult = side !== null && !flipping;

  return (
    <div className="perspective-[600px] w-28 h-28">
      <div
        className={`relative w-full h-full transition-transform duration-700 [transform-style:preserve-3d] ${
          flipping ? "animate-coin-flip" : showResult && !isHeads ? "[transform:rotateY(180deg)]" : ""
        }`}
      >
        {/* Heads side */}
        <div className="absolute inset-0 [backface-visibility:hidden] flex items-center justify-center">
          <svg viewBox="0 0 112 112" className="w-full h-full drop-shadow-lg">
            <defs>
              <radialGradient id="gold-grad" cx="40%" cy="35%" r="60%">
                <stop offset="0%" stopColor="hsl(45, 100%, 70%)" />
                <stop offset="50%" stopColor="hsl(42, 90%, 55%)" />
                <stop offset="100%" stopColor="hsl(38, 80%, 40%)" />
              </radialGradient>
            </defs>
            <circle cx="56" cy="56" r="52" fill="url(#gold-grad)" stroke="hsl(38, 70%, 35%)" strokeWidth="4" />
            <circle cx="56" cy="56" r="44" fill="none" stroke="hsl(45, 80%, 65%)" strokeWidth="1" opacity="0.5" />
            <text x="56" y="64" textAnchor="middle" fontSize="36" fontWeight="bold" fill="hsl(38, 60%, 25%)" fontFamily="monospace">H</text>
          </svg>
          {showResult && won === true && (
            <div className="absolute inset-0 rounded-full shadow-[0_0_20px_hsl(var(--casino-neon)/0.5)]" />
          )}
        </div>
        {/* Tails side */}
        <div className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)] flex items-center justify-center">
          <svg viewBox="0 0 112 112" className="w-full h-full drop-shadow-lg">
            <defs>
              <radialGradient id="silver-grad" cx="40%" cy="35%" r="60%">
                <stop offset="0%" stopColor="hsl(220, 10%, 80%)" />
                <stop offset="50%" stopColor="hsl(220, 8%, 65%)" />
                <stop offset="100%" stopColor="hsl(220, 6%, 45%)" />
              </radialGradient>
            </defs>
            <circle cx="56" cy="56" r="52" fill="url(#silver-grad)" stroke="hsl(220, 5%, 38%)" strokeWidth="4" />
            <circle cx="56" cy="56" r="44" fill="none" stroke="hsl(220, 10%, 72%)" strokeWidth="1" opacity="0.5" />
            <text x="56" y="64" textAnchor="middle" fontSize="36" fontWeight="bold" fill="hsl(220, 5%, 20%)" fontFamily="monospace">T</text>
          </svg>
          {showResult && won === true && (
            <div className="absolute inset-0 rounded-full shadow-[0_0_20px_hsl(var(--casino-neon)/0.5)]" />
          )}
        </div>
      </div>
    </div>
  );
}

export default function CoinflipGame() {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [choice, setChoice] = useState<"heads" | "tails">("heads");
  const [result, setResult] = useState<"heads" | "tails" | null>(null);
  const [lastWin, setLastWin] = useState<boolean | null>(null);
  const [flipping, setFlipping] = useState(false);
  const [idleSide, setIdleSide] = useState<"heads" | "tails">("heads");
  const [idleFlipping, setIdleFlipping] = useState(false);
  const autoBet = useAutoBet(betAmount, setBetAmount);
  const autoBetTimerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => { fetchBalance(); }, [fetchBalance]);
  useEffect(() => () => { if (autoBetTimerRef.current) clearTimeout(autoBetTimerRef.current); }, []);

  // Cinematic idle: coin keeps flipping between bets
  useEffect(() => {
    if (flipping || result !== null) return;
    let alive = true;
    const cycle = () => {
      if (!alive) return;
      setIdleFlipping(true);
      setTimeout(() => {
        if (!alive) return;
        setIdleSide((s) => (s === "heads" ? "tails" : "heads"));
        setIdleFlipping(false);
      }, 700);
    };
    cycle();
    const id = setInterval(cycle, 2400);
    return () => { alive = false; clearInterval(id); };
  }, [flipping, result]);

  const executeBet = useCallback(async () => {
    setFlipping(true);
    playCoinFlip();
    try {
      const res = await placeBet("coinflip", parseFloat(betAmount), { choice });
      setTimeout(() => {
        if (res?.success) {
          const profit = res.is_win ? res.payout - parseFloat(betAmount) : -parseFloat(betAmount);
          setResult(res.result.result as "heads" | "tails"); setLastWin(res.is_win);
          if (res.is_win) { playWin(); toast.success(`Won ${res.payout.toFixed(2)} USDT!`); }
          else { playLoss(); toast.error(`Lost! Coin landed on ${res.result.result}`); }

          if (autoBet.state.running) {
            const shouldContinue = autoBet.onResult(res.is_win, profit);
            if (shouldContinue) autoBetTimerRef.current = setTimeout(executeBet, 1500);
          }
        } else toast.error(res?.error || "Bet failed");
        setFlipping(false);
      }, 1000);
    } catch (e: any) { toast.error(e.message); setFlipping(false); autoBet.stop(); }
  }, [betAmount, choice, placeBet, autoBet]);

  const handleFlip = () => executeBet();
  const handleAutoStart = () => { autoBet.start(); setTimeout(executeBet, 100); };

  return (
    <div className="casino-glass rounded-2xl overflow-hidden">
      <div className="flex items-center gap-3 p-5 border-b border-casino-border">
        <Coins className="h-5 w-5 casino-neon-text" />
        <h2 className="font-bold text-white">Coin Flip</h2>
      </div>

      <div className="p-5 space-y-5">
        <div className="flex items-center justify-center h-36">
          <CoinSVG side={result ?? idleSide} flipping={flipping || idleFlipping} won={result ? lastWin : null} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          {(["heads", "tails"] as const).map((side) => (
            <button key={side} onClick={() => setChoice(side)} disabled={autoBet.state.running}
              className={`py-3 rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2 ${
                choice === side
                  ? "casino-neon-gradient text-black shadow-md casino-neon-glow"
                  : "bg-casino-surface text-[hsl(0,0%,55%)] border border-casino-border hover:border-[hsl(var(--casino-neon)/0.3)]"
              }`}>
              <svg viewBox="0 0 24 24" className="w-5 h-5">
                <circle cx="12" cy="12" r="10" fill={side === "heads" ? "hsl(42, 90%, 55%)" : "hsl(220, 8%, 65%)"} stroke={side === "heads" ? "hsl(38, 70%, 35%)" : "hsl(220, 5%, 38%)"} strokeWidth="2" />
                <text x="12" y="16" textAnchor="middle" fontSize="12" fontWeight="bold" fill={side === "heads" ? "hsl(38, 60%, 25%)" : "hsl(220, 5%, 20%)"} fontFamily="monospace">{side === "heads" ? "H" : "T"}</text>
              </svg>
              {side.charAt(0).toUpperCase() + side.slice(1)}
            </button>
          ))}
        </div>

        <div className="bg-casino-bg-from rounded-xl p-3 text-center text-sm border border-casino-border">
          <span className="text-[hsl(222,15%,42%)]">Multiplier: </span>
          <span className="font-bold casino-neon-text">1.92x</span>
          <span className="text-[hsl(222,15%,35%)] ml-2">(50% chance)</span>
        </div>

        <QuickBetChips value={betAmount} onChange={setBetAmount} disabled={autoBet.state.running} />
        <div className="flex gap-2">
          <Input type="number" value={betAmount} onChange={(e) => setBetAmount(e.target.value)} min={0.1} step={0.1}
            className="flex-1 bg-casino-surface border-casino-border text-white" disabled={autoBet.state.running} />
          <Button onClick={() => setBetAmount((parseFloat(betAmount) / 2).toFixed(2))} variant="outline" size="sm"
            className="border-casino-border bg-casino-surface text-[hsl(0,0%,55%)] hover:text-white" disabled={autoBet.state.running}>½</Button>
          <Button onClick={() => setBetAmount((parseFloat(betAmount) * 2).toFixed(2))} variant="outline" size="sm"
            className="border-casino-border bg-casino-surface text-[hsl(0,0%,55%)] hover:text-white" disabled={autoBet.state.running}>2x</Button>
        </div>

        <Button onClick={handleFlip} disabled={loading || flipping || autoBet.state.running} className="w-full casino-neon-gradient text-black font-semibold h-11 hover:opacity-90">
          {flipping ? "Flipping..." : `Flip Coin — ${betAmount} USDT`}
        </Button>

        <AutoBetPanel config={autoBet.config} setConfig={autoBet.setConfig} state={autoBet.state}
          onStart={handleAutoStart} onStop={autoBet.stop} disabled={loading || flipping} />
      </div>
    </div>
  );
}
