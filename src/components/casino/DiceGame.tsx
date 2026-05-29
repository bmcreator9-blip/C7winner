import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import { useAutoBet } from "@/hooks/useAutoBet";
import AutoBetPanel from "@/components/casino/AutoBetPanel";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { Dices, ArrowUpDown } from "lucide-react";
import { playDiceRoll, playWin, playBigWin, playLoss, playBetPlaced } from "@/lib/sounds";
import Dice3D from "@/components/dtx/festive/Dice3D";

export default function DiceGame() {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [target, setTarget] = useState(50);
  const [isOver, setIsOver] = useState(true);
  const [result, setResult] = useState<number | null>(null);
  const [lastWin, setLastWin] = useState<boolean | null>(null);
  const [idleFace, setIdleFace] = useState(1);
  const [idleRolling, setIdleRolling] = useState(false);
  const autoBet = useAutoBet(betAmount, setBetAmount);
  const autoBetTimerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => { fetchBalance(); }, [fetchBalance]);
  useEffect(() => () => { if (autoBetTimerRef.current) clearTimeout(autoBetTimerRef.current); }, []);

  // Cinematic idle: dice keeps rolling between bets
  useEffect(() => {
    if (loading || result !== null) return;
    let alive = true;
    const tick = () => {
      if (!alive) return;
      setIdleRolling(true);
      setTimeout(() => {
        if (!alive) return;
        setIdleFace(1 + Math.floor(Math.random() * 6));
        setIdleRolling(false);
      }, 600);
    };
    tick();
    const id = setInterval(tick, 2200);
    return () => { alive = false; clearInterval(id); };
  }, [loading, result]);

  const winChance = isOver ? (100 - target) : target;
  const multiplier = Math.floor((0.96 / (winChance / 100)) * 100) / 100;

  const executeBet = useCallback(async () => {
    try {
      playDiceRoll();
      const res = await placeBet("dice", parseFloat(betAmount), { target, is_over: isOver });
      if (res?.success) {
        const profit = res.is_win ? res.payout - parseFloat(betAmount) : -parseFloat(betAmount);
        setResult(res.result.result); setLastWin(res.is_win);
        if (res.is_win) { (res.multiplier >= 3 ? playBigWin : playWin)(); toast.success(`Won ${res.payout.toFixed(2)} USDT @ ${res.multiplier}x!`); }
        else { playLoss(); toast.error(`Lost! Rolled ${res.result.result.toFixed(2)}`); }

        if (autoBet.state.running) {
          const shouldContinue = autoBet.onResult(res.is_win, profit);
          if (shouldContinue) autoBetTimerRef.current = setTimeout(executeBet, 1000);
        }
      } else toast.error(res?.error || "Bet failed");
    } catch (e: any) { toast.error(e.message); autoBet.stop(); }
  }, [betAmount, target, isOver, placeBet, autoBet]);

  const handleRoll = () => executeBet();
  const handleAutoStart = () => { autoBet.start(); setTimeout(executeBet, 100); };

  return (
    <div
      key={result === null ? "idle" : `r-${result}-${lastWin}`}
      data-result={result === null ? undefined : lastWin ? "win" : "loss"}
      className="casino-glass rounded-2xl overflow-hidden relative"
    >
      <div className="flex items-center gap-3 p-5 border-b border-casino-border">
        <Dices className="h-5 w-5 casino-gold-text" />
        <h2 className="font-bold text-white">Dice</h2>
      </div>

      <div className="p-5 space-y-5">
        <div className="flex items-center justify-center rounded-2xl bg-casino-bg-from border border-casino-border p-3 relative overflow-hidden">
          <div className="w-32 h-32 sm:w-40 sm:h-40">
            <Dice3D
              rolling={loading || idleRolling}
              result={result !== null ? Math.max(1, Math.min(6, Math.ceil(result / (100 / 6)))) : idleFace}
            />
          </div>
          {result !== null && (
            <div className="absolute right-4 top-1/2 -translate-y-1/2 text-right">
              {lastWin ? (
                <span className="win-pop text-3xl sm:text-4xl font-extrabold tabular-nums">{result.toFixed(2)}</span>
              ) : (
                <span className="text-3xl sm:text-4xl font-bold tabular-nums text-[hsl(1,83%,63%)]">{result.toFixed(2)}</span>
              )}
              <div className={`text-[10px] mt-1 font-semibold uppercase tracking-wider ${lastWin ? "casino-neon-text" : "text-[hsl(1,83%,63%)]"}`}>{lastWin ? "WIN" : "LOSS"}</div>
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div className="flex justify-between text-sm">
            <span className="text-[hsl(222,15%,42%)]">Target: <span className="text-white font-medium">{target}</span></span>
            <span className="text-[hsl(222,15%,42%)]">Roll {isOver ? "Over" : "Under"}</span>
          </div>
          <input type="range" min={5} max={95} value={target} onChange={(e) => setTarget(parseInt(e.target.value))}
            className="w-full accent-casino-neon h-2 rounded-full" disabled={autoBet.state.running} />
          <Button variant="ghost" size="sm" onClick={() => setIsOver(!isOver)} disabled={autoBet.state.running}
            className="w-full text-[hsl(222,15%,45%)] hover:casino-neon-text hover:bg-casino-surface gap-2">
            <ArrowUpDown className="h-3.5 w-3.5" /> Switch to Roll {isOver ? "Under" : "Over"}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="bg-casino-bg-from rounded-xl p-3 text-center border border-casino-border">
            <div className="text-[hsl(222,15%,35%)] text-xs mb-1">Win Chance</div>
            <div className="font-bold text-white">{winChance.toFixed(1)}%</div>
          </div>
          <div className="bg-casino-bg-from rounded-xl p-3 text-center border border-casino-border">
            <div className="text-[hsl(222,15%,35%)] text-xs mb-1">Multiplier</div>
            <div className="font-bold casino-neon-text">{multiplier}x</div>
          </div>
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

        <Button onClick={handleRoll} disabled={loading || autoBet.state.running} className="juicy-btn w-full casino-neon-gradient text-black font-semibold h-11 hover:opacity-90">
          {loading ? "Rolling..." : `Roll Dice — ${betAmount} USDT`}
        </Button>

        <AutoBetPanel config={autoBet.config} setConfig={autoBet.setConfig} state={autoBet.state}
          onStart={handleAutoStart} onStop={autoBet.stop} disabled={loading} />
      </div>
    </div>
  );
}
