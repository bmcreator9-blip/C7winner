import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import { useAutoBet } from "@/hooks/useAutoBet";
import AutoBetPanel from "@/components/casino/AutoBetPanel";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { Target } from "lucide-react";
import { playWin, playLoss, playBetPlaced } from "@/lib/sounds";
import LimboCanvas from "@/components/casino/LimboCanvas";

export default function LimboGame() {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [targetMultiplier, setTargetMultiplier] = useState("2.00");
  const [result, setResult] = useState<number | null>(null);
  const [lastWin, setLastWin] = useState<boolean | null>(null);
  const [animating, setAnimating] = useState(false);
  const autoBet = useAutoBet(betAmount, setBetAmount);
  const autoBetTimerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => { fetchBalance(); }, [fetchBalance]);
  useEffect(() => () => { if (autoBetTimerRef.current) clearTimeout(autoBetTimerRef.current); }, []);

  const winChance = Math.min(96 / parseFloat(targetMultiplier || "2"), 96);

  const executeBet = useCallback(async () => {
    const target = parseFloat(targetMultiplier);
    if (target < 1.01 || target > 1000000) { toast.error("Target must be between 1.01x and 1,000,000x"); return; }
    setAnimating(true);
    playBetPlaced();
    try {
      const res = await placeBet("limbo", parseFloat(betAmount), { target_multiplier: target });
      setTimeout(() => {
        if (res?.success) {
          const profit = res.is_win ? res.payout - parseFloat(betAmount) : -parseFloat(betAmount);
          setResult(res.result.result_multiplier); setLastWin(res.is_win);
          if (res.is_win) { playWin(); toast.success(`Won ${res.payout.toFixed(2)} USDT at ${res.result.result_multiplier.toFixed(2)}x!`); }
          else { playLoss(); toast.error(`Busted at ${res.result.result_multiplier.toFixed(2)}x — needed ${target.toFixed(2)}x`); }

          if (autoBet.state.running) {
            const shouldContinue = autoBet.onResult(res.is_win, profit);
            if (shouldContinue) autoBetTimerRef.current = setTimeout(executeBet, 1000);
          }
        } else toast.error(res?.error || "Bet failed");
        setAnimating(false);
      }, 600);
    } catch (e: any) { toast.error(e.message); setAnimating(false); autoBet.stop(); }
  }, [betAmount, targetMultiplier, placeBet, autoBet]);

  const handleBet = () => executeBet();
  const handleAutoStart = () => { autoBet.start(); setTimeout(executeBet, 100); };

  return (
    <div className="casino-glass rounded-2xl overflow-hidden">
      <div className="flex items-center gap-3 p-5 border-b border-casino-border">
        <Target className="h-5 w-5 casino-neon-text" />
        <h2 className="font-bold text-white">Limbo</h2>
      </div>

      <div className="p-5 space-y-5">
        <div
          className="relative h-64 rounded-2xl overflow-hidden border border-casino-border"
          style={{ background: "#0a0220", boxShadow: "0 8px 32px rgba(0,0,0,0.45)" }}
        >
          <LimboCanvas
            target={parseFloat(targetMultiplier || "2")}
            liveResult={result !== null ? { mult: result, win: !!lastWin } : null}
            className="absolute inset-0 w-full h-full"
          />
        </div>

        <div className="space-y-2">
          <label className="text-xs text-muted-foreground font-medium">Target Multiplier</label>
          <Input type="number" value={targetMultiplier} onChange={(e) => setTargetMultiplier(e.target.value)} min={1.01} max={1000000} step={0.01}
            className="bg-casino-surface border-casino-border text-white text-center text-lg font-bold" disabled={autoBet.state.running} />
          <div className="flex gap-2">
            {[1.5, 2, 3, 5, 10, 100].map((m) => (
              <button key={m} onClick={() => setTargetMultiplier(m.toFixed(2))} disabled={autoBet.state.running}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  parseFloat(targetMultiplier) === m ? "casino-neon-gradient text-black"
                    : "bg-casino-surface text-[hsl(0,0%,55%)] border border-casino-border hover:border-[hsl(var(--casino-neon)/0.3)]"
                }`}>{m}x</button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="bg-casino-bg-from rounded-xl p-3 text-center border border-casino-border">
            <span className="text-[hsl(222,15%,42%)] text-xs">Multiplier</span>
            <div className="font-bold casino-neon-text text-lg">{parseFloat(targetMultiplier || "2").toFixed(2)}x</div>
          </div>
          <div className="bg-casino-bg-from rounded-xl p-3 text-center border border-casino-border">
            <span className="text-[hsl(222,15%,42%)] text-xs">Win Chance</span>
            <div className="font-bold text-white text-lg">{winChance.toFixed(2)}%</div>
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

        <Button onClick={handleBet} disabled={loading || animating || autoBet.state.running} className="w-full casino-neon-gradient text-black font-semibold h-11 hover:opacity-90">
          {animating ? "Rolling..." : `Bet — ${betAmount} USDT`}
        </Button>

        <AutoBetPanel config={autoBet.config} setConfig={autoBet.setConfig} state={autoBet.state}
          onStart={handleAutoStart} onStop={autoBet.stop} disabled={loading || animating} />
      </div>
    </div>
  );
}
