import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import { useAutoBet } from "@/hooks/useAutoBet";
import AutoBetPanel from "@/components/casino/AutoBetPanel";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { Grid3X3 } from "lucide-react";
import { playWin, playLoss, playBetPlaced, playRevealSafe } from "@/lib/sounds";


const GRID_SIZE = 40;
const MAX_PICKS = 10;

export default function KenoGame() {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [picks, setPicks] = useState<number[]>([]);
  const [drawn, setDrawn] = useState<number[]>([]);
  const [hits, setHits] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const [lastResult, setLastResult] = useState<{ multiplier: number; payout: number } | null>(null);
  const [lastWin, setLastWin] = useState<boolean | null>(null);
  const [outcomeKey, setOutcomeKey] = useState(0);
  const [idleHighlight, setIdleHighlight] = useState<number[]>([]);
  const autoBet = useAutoBet(betAmount, setBetAmount);
  const autoBetTimerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => { fetchBalance(); }, [fetchBalance]);
  useEffect(() => () => { if (autoBetTimerRef.current) clearTimeout(autoBetTimerRef.current); }, []);

  // Cinematic idle: shimmer wave across the tiles between rounds
  useEffect(() => {
    if (playing) return;
    const id = setInterval(() => {
      const arr: number[] = [];
      const start = 1 + Math.floor(Math.random() * GRID_SIZE);
      for (let i = 0; i < 5; i++) arr.push(((start + i - 1) % GRID_SIZE) + 1);
      setIdleHighlight(arr);
    }, 320);
    return () => clearInterval(id);
  }, [playing]);

  const togglePick = (n: number) => {
    if (playing || autoBet.state.running) return;
    if (picks.includes(n)) setPicks(picks.filter((p) => p !== n));
    else if (picks.length < MAX_PICKS) setPicks([...picks, n]);
  };

  const autoSelect = (count: number) => {
    if (playing || autoBet.state.running) return;
    const available = Array.from({ length: GRID_SIZE }, (_, i) => i + 1);
    const shuffled = available.sort(() => Math.random() - 0.5);
    setPicks(shuffled.slice(0, count));
  };

  const executeBet = useCallback(async () => {
    if (picks.length === 0) { toast.error("Pick at least 1 number"); return; }
    setPlaying(true);
    setDrawn([]); setHits([]); setLastResult(null);
    playBetPlaced();
    try {
      const res = await placeBet("keno", parseFloat(betAmount), { picks, num_picks: picks.length });
      if (res?.success) {
        const drawnNums: number[] = res.result.drawn_numbers;
        for (let i = 0; i < drawnNums.length; i++) {
          await new Promise((r) => setTimeout(r, 80));
          setDrawn((prev) => [...prev, drawnNums[i]]);
          if (picks.includes(drawnNums[i])) { playRevealSafe(); setHits((prev) => [...prev, drawnNums[i]]); }
        }
        await new Promise((r) => setTimeout(r, 200));
        const profit = res.is_win ? res.payout - parseFloat(betAmount) : -parseFloat(betAmount);
        setLastResult({ multiplier: res.multiplier, payout: res.payout });
        setLastWin(res.is_win); setOutcomeKey((k) => k + 1);
        if (res.is_win) { playWin(); toast.success(`${res.result.hits} hits! Won ${res.payout.toFixed(2)} USDT`); }
        else { playLoss(); toast.error(`${res.result.hits} hits — no payout`); }

        if (autoBet.state.running) {
          const shouldContinue = autoBet.onResult(res.is_win, profit);
          if (shouldContinue) autoBetTimerRef.current = setTimeout(executeBet, 1500);
        }
      } else toast.error(res?.error || "Bet failed");
    } catch (e: any) { toast.error(e.message); autoBet.stop(); }
    setPlaying(false);
  }, [picks, betAmount, placeBet, autoBet]);

  const handlePlay = () => executeBet();
  const handleAutoStart = () => { autoBet.start(); setTimeout(executeBet, 100); };

  const clearGame = () => { setPicks([]); setDrawn([]); setHits([]); setLastResult(null); };

  return (
    <div
      key={`keno-${outcomeKey}`}
      data-result={lastWin === null ? undefined : lastWin ? "win" : "loss"}
      className="casino-glass rounded-2xl overflow-hidden"
    >
      <div className="flex items-center justify-between p-5 border-b border-casino-border">
        <div className="flex items-center gap-3">
          <Grid3X3 className="h-5 w-5 casino-neon-text" />
          <h2 className="font-bold text-white">Keno</h2>
        </div>
        <span className="text-xs text-muted-foreground">{picks.length}/{MAX_PICKS} picked</span>
      </div>

      <div className="p-5 space-y-4">
        <div className="grid grid-cols-8 gap-1.5">
          {Array.from({ length: GRID_SIZE }, (_, i) => i + 1).map((n) => {
            const isPicked = picks.includes(n);
            const isDrawn = drawn.includes(n);
            const isHit = hits.includes(n);
            const isIdleGlow = !playing && drawn.length === 0 && !isPicked && idleHighlight.includes(n);
            return (
              <button key={n} onClick={() => togglePick(n)}
                className={`aspect-square rounded-lg text-xs font-bold flex items-center justify-center transition-all active:scale-90 ${
                  isHit ? "casino-neon-gradient text-black casino-neon-glow"
                    : isDrawn && isPicked ? "bg-[hsl(1,83%,63%/0.2)] text-[hsl(1,83%,63%)] border border-[hsl(1,83%,63%/0.4)]"
                    : isDrawn ? "bg-casino-surface text-[hsl(222,15%,45%)] border border-casino-border"
                    : isPicked ? "bg-[hsl(var(--casino-neon)/0.15)] casino-neon-text border border-[hsl(var(--casino-neon)/0.4)]"
                    : isIdleGlow ? "bg-[hsl(var(--casino-neon)/0.08)] text-white border border-[hsl(var(--casino-neon)/0.4)] shadow-[0_0_8px_hsl(var(--casino-neon)/0.4)]"
                    : "bg-casino-bg-from text-[hsl(0,0%,55%)] border border-casino-border hover:border-[hsl(var(--casino-neon)/0.3)] hover:text-white"
                }`}>
                {n}
              </button>
            );
          })}
        </div>

        <div className="flex gap-2">
          {[1, 3, 5, 10].map((c) => (
            <button key={c} onClick={() => autoSelect(c)} disabled={autoBet.state.running}
              className="flex-1 py-1.5 rounded-lg text-xs font-semibold bg-casino-surface text-[hsl(0,0%,55%)] border border-casino-border hover:text-white transition-colors">
              Auto {c}
            </button>
          ))}
          <button onClick={clearGame} disabled={autoBet.state.running}
            className="flex-1 py-1.5 rounded-lg text-xs font-semibold bg-casino-surface text-[hsl(1,83%,63%)] border border-casino-border hover:border-[hsl(1,83%,63%/0.4)] transition-colors">
            Clear
          </button>
        </div>

        {lastResult && (
          <div className={`text-center text-lg font-bold ${lastResult.multiplier > 0 ? "win-pop" : "text-[hsl(1,83%,63%)]"}`}>
            {lastResult.multiplier > 0 ? `${lastResult.multiplier}x — +${lastResult.payout.toFixed(2)} USDT` : "No payout"}
          </div>
        )}

        <QuickBetChips value={betAmount} onChange={setBetAmount} disabled={autoBet.state.running} />
        <div className="flex gap-2">
          <Input type="number" value={betAmount} onChange={(e) => setBetAmount(e.target.value)} min={0.1} step={0.1}
            className="flex-1 bg-casino-surface border-casino-border text-white" disabled={autoBet.state.running} />
          <Button onClick={() => setBetAmount((parseFloat(betAmount) / 2).toFixed(2))} variant="outline" size="sm"
            className="border-casino-border bg-casino-surface text-[hsl(0,0%,55%)] hover:text-white" disabled={autoBet.state.running}>½</Button>
          <Button onClick={() => setBetAmount((parseFloat(betAmount) * 2).toFixed(2))} variant="outline" size="sm"
            className="border-casino-border bg-casino-surface text-[hsl(0,0%,55%)] hover:text-white" disabled={autoBet.state.running}>2x</Button>
        </div>

        <Button onClick={handlePlay} disabled={loading || playing || picks.length === 0 || autoBet.state.running} className="juicy-btn w-full casino-neon-gradient text-black font-semibold h-11 hover:opacity-90">
          {playing ? "Drawing..." : `Play Keno — ${betAmount} USDT`}
        </Button>

        <AutoBetPanel config={autoBet.config} setConfig={autoBet.setConfig} state={autoBet.state}
          onStart={handleAutoStart} onStop={autoBet.stop} disabled={loading || playing || picks.length === 0} />
      </div>
    </div>
  );
}
