import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import { Bomb } from "lucide-react";
import { playBetPlaced, playRevealSafe, playRevealBomb, playCashout, playWin } from "@/lib/sounds";
import QuickBetChips from "@/components/casino/QuickBetChips";
import Mines3DGrid, { type MinesCellState } from "@/components/dtx/festive/Mines3DGrid";

export default function MinesGame() {
  const { placeBet, revealTile, minesCashout, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [mineCount, setMineCount] = useState(3);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<number[]>([]);
  const [minePositions, setMinePositions] = useState<number[]>([]);
  const [gameOver, setGameOver] = useState(false);
  const [currentMultiplier, setCurrentMultiplier] = useState(1);
  const [lastOutcome, setLastOutcome] = useState<"win" | "loss" | null>(null);
  const [outcomeKey, setOutcomeKey] = useState(0);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    fetchBalance();
    return () => { mountedRef.current = false; };
  }, [fetchBalance]);

  const handleStart = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const res = await placeBet("mines", parseFloat(betAmount), { mine_count: mineCount });
      if (!mountedRef.current) return;
      if (res?.success) {
        playBetPlaced();
        setSessionId(res.session_id); setRevealed([]); setMinePositions([]); setGameOver(false); setCurrentMultiplier(1); setLastOutcome(null);
        toast.success("Game started!");
      } else toast.error(res?.error || "Failed to start");
    } catch (e: any) { toast.error(e.message); }
    finally { busyRef.current = false; }
  };

  const handleReveal = async (index: number) => {
    if (busyRef.current || !sessionId || gameOver || revealed.includes(index)) return;
    busyRef.current = true;
    try {
      const res = await revealTile(sessionId, index);
      if (!mountedRef.current) return;
      if (res.is_mine) {
        playRevealBomb();
        setMinePositions(res.mine_positions); setRevealed([...revealed, index]); setGameOver(true); setSessionId(null);
        setLastOutcome("loss"); setOutcomeKey(k => k + 1);
        toast.error("💥 BOOM!");
      } else {
        playRevealSafe();
        setRevealed(res.revealed); setCurrentMultiplier(res.multiplier);
        if (res.tiles_remaining === 0) { setGameOver(true); setSessionId(null); setLastOutcome("win"); setOutcomeKey(k => k + 1); playWin(); toast.success(`Won @ ${res.multiplier}x`); }
      }
    } catch (e: any) { toast.error(e.message); }
    finally { busyRef.current = false; }
  };

  const handleCashout = async () => {
    if (busyRef.current || !sessionId) return;
    busyRef.current = true;
    try {
      const res = await minesCashout(sessionId);
      if (!mountedRef.current) return;
      if (res.success) { playCashout(); setMinePositions(res.mine_positions); setGameOver(true); setSessionId(null); setLastOutcome("win"); setOutcomeKey(k => k + 1); toast.success(`Cashed out ${res.payout.toFixed(2)} USDT @ ${res.multiplier}x!`); }
    } catch (e: any) { toast.error(e.message); }
    finally { busyRef.current = false; }
  };

  return (
    <div key={outcomeKey} data-result={lastOutcome ?? undefined} className="casino-glass rounded-2xl overflow-hidden relative">
      <div className="flex items-center gap-3 p-5 border-b border-casino-border">
        <Bomb className="h-5 w-5 casino-gold-text" />
        <h2 className="font-bold text-white">Mines</h2>
      </div>

      <div className="p-5 space-y-5">
        {(() => {
          const states: MinesCellState[] = Array.from({ length: 25 }, (_, i) => {
            if (minePositions.includes(i)) return "mine";
            if (revealed.includes(i)) return "safe";
            if (!sessionId || gameOver) return "disabled";
            return "hidden";
          });
          return (
            <Mines3DGrid
              states={states}
              onReveal={handleReveal}
              disabled={!sessionId || gameOver || loading}
            />
          );
        })()}

        {sessionId && revealed.length > 0 && (
          <div className="flex items-center justify-between bg-casino-bg-from rounded-2xl p-4 border border-casino-border">
            <div>
              <span className="text-[hsl(222,15%,42%)] text-sm">Current: </span>
              <span className="font-bold casino-neon-text text-xl">{currentMultiplier}x</span>
            </div>
            <Button onClick={handleCashout} disabled={loading} className="juicy-btn casino-neon-gradient text-black font-semibold hover:opacity-90 disabled:opacity-50">
              {loading ? "Cashing out…" : `Cash Out (${(parseFloat(betAmount) * currentMultiplier).toFixed(2)} USDT)`}
            </Button>
          </div>
        )}

        {!sessionId && (
          <>
            <div className="flex gap-3 items-center">
              <span className="text-sm text-[hsl(222,15%,42%)] whitespace-nowrap">Mines:</span>
              <Select value={mineCount.toString()} onValueChange={(v) => setMineCount(parseInt(v))}>
                <SelectTrigger className="w-20 bg-casino-surface border-casino-border text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-casino-card border-casino-border">
                  {[1, 3, 5, 7, 10, 15, 20, 24].map(n => (
                    <SelectItem key={n} value={n.toString()} className="text-white">{n}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input type="number" value={betAmount} onChange={(e) => setBetAmount(e.target.value)} min={0.1} step={0.1}
                className="flex-1 bg-casino-surface border-casino-border text-white" />
            </div>
            <QuickBetChips value={betAmount} onChange={setBetAmount} disabled={loading} />
            <Button onClick={handleStart} disabled={loading} className="juicy-btn w-full casino-gold-gradient text-black font-semibold h-11 hover:opacity-90">
              {loading ? "Starting..." : `Start Game — ${betAmount} USDT`}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
