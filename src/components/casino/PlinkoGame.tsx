import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import { useAutoBet } from "@/hooks/useAutoBet";
import AutoBetPanel from "@/components/casino/AutoBetPanel";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { CircleDot } from "lucide-react";
import { playPlinkoBounce, playWin, playBigWin, playLoss } from "@/lib/sounds";
import Plinko3DDrop from "@/components/dtx/festive/Plinko3DDrop";

const RISK_MULTIPLIERS: Record<string, number[]> = {
  low: [1.2, 1.1, 1.0, 0.8, 0.5, 0.3, 0.5, 0.8, 1.0, 1.1, 1.2],
  medium: [3.0, 1.5, 1.2, 0.8, 0.5, 0.2, 0.5, 0.8, 1.2, 1.5, 3.0],
  high: [10, 3.0, 1.5, 0.8, 0.3, 0.1, 0.3, 0.8, 1.5, 3.0, 10],
};

export default function PlinkoGame() {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [risk, setRisk] = useState("medium");
  const [result, setResult] = useState<{ slotIndex: number; multiplier: number } | null>(null);
  const [lastWin, setLastWin] = useState<boolean | null>(null);
  const autoBet = useAutoBet(betAmount, setBetAmount);
  const autoBetTimerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => { fetchBalance(); }, [fetchBalance]);
  useEffect(() => () => { if (autoBetTimerRef.current) clearTimeout(autoBetTimerRef.current); }, []);
  const mults = RISK_MULTIPLIERS[risk];

  const executeBet = useCallback(async () => {
    setResult(null);
    try {
      for (let i = 0; i < 6; i++) setTimeout(() => playPlinkoBounce(), i * 120);
      const res = await placeBet("plinko", parseFloat(betAmount), { risk });
      if (res?.success) {
        const profit = res.is_win ? res.payout - parseFloat(betAmount) : (res.result.multiplier * parseFloat(betAmount)) - parseFloat(betAmount);
        setResult({ slotIndex: res.result.slot_index, multiplier: res.result.multiplier }); setLastWin(res.is_win);
        if (res.is_win) { (res.result.multiplier >= 3 ? playBigWin : playWin)(); toast.success(`Won ${res.payout.toFixed(2)} USDT @ ${res.result.multiplier}x!`); }
        else { playLoss(); toast.error(`Landed on ${res.result.multiplier}x`); }

        if (autoBet.state.running) {
          const shouldContinue = autoBet.onResult(res.is_win, profit);
          if (shouldContinue) autoBetTimerRef.current = setTimeout(executeBet, 1200);
        }
      } else toast.error(res?.error || "Bet failed");
    } catch (e: any) { toast.error(e.message); autoBet.stop(); }
  }, [betAmount, risk, placeBet, autoBet]);

  const handleDrop = () => executeBet();
  const handleAutoStart = () => { autoBet.start(); setTimeout(executeBet, 100); };

  return (
    <div
      key={result === null ? "idle" : `r-${result.slotIndex}-${lastWin}`}
      data-result={result === null ? undefined : lastWin ? "win" : "loss"}
      className="casino-glass rounded-2xl overflow-hidden"
    >
      <div className="flex items-center gap-3 p-5 border-b border-casino-border">
        <CircleDot className="h-5 w-5 casino-neon-text" />
        <h2 className="font-bold text-white">Plinko</h2>
      </div>

      <div className="p-5 space-y-5">
        <div className="flex gap-1.5 justify-center">
          {mults.map((m, i) => (
            <div key={i} className={`flex-1 text-center py-3.5 rounded-xl text-xs font-bold transition-all duration-300 ${
              result?.slotIndex === i
                ? m >= 1 ? "bg-[hsl(var(--casino-neon)/0.2)] border-2 border-casino-neon casino-neon-text scale-110 casino-neon-glow"
                        : "bg-[hsl(1,83%,63%/0.15)] border-2 border-[hsl(1,83%,63%)] text-[hsl(1,83%,63%)] scale-110"
                : m >= 1 ? "bg-[hsl(var(--casino-neon)/0.05)] text-[hsl(160,40%,40%)] border border-[hsl(var(--casino-neon)/0.1)]"
                        : "bg-casino-surface text-[hsl(222,15%,35%)] border border-casino-border"
            }`}>{m}x</div>
          ))}
        </div>

        <div className="rounded-2xl bg-casino-bg-from border border-casino-border overflow-hidden">
          <div className="h-64 sm:h-80 relative">
            <Plinko3DDrop
              slotCount={mults.length}
              targetSlot={result?.slotIndex ?? null}
              dropping={loading}
              className="absolute inset-0"
            />
            {result && (
              <div className="absolute bottom-2 right-3 z-10 pointer-events-none">
                <span className={`text-2xl sm:text-3xl font-bold tabular-nums drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] ${lastWin ? "win-pop" : "text-[hsl(1,83%,63%)]"}`}>{result.multiplier}x</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex gap-3 items-center">
          <span className="text-sm text-[hsl(222,15%,42%)]">Risk:</span>
          <Select value={risk} onValueChange={setRisk} disabled={autoBet.state.running}>
            <SelectTrigger className="w-28 bg-casino-surface border-casino-border text-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-casino-card border-casino-border">
              <SelectItem value="low" className="text-white">Low</SelectItem>
              <SelectItem value="medium" className="text-white">Medium</SelectItem>
              <SelectItem value="high" className="text-white">High</SelectItem>
            </SelectContent>
          </Select>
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

        <Button onClick={handleDrop} disabled={loading || autoBet.state.running} className="juicy-btn w-full casino-neon-gradient text-black font-semibold h-11 hover:opacity-90">
          {loading ? "Dropping..." : `Drop Ball — ${betAmount} USDT`}
        </Button>

        <AutoBetPanel config={autoBet.config} setConfig={autoBet.setConfig} state={autoBet.state}
          onStart={handleAutoStart} onStop={autoBet.stop} disabled={loading} />
      </div>
    </div>
  );
}
