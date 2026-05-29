import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { Sparkles } from "lucide-react";
import { playWin, playLoss } from "@/lib/sounds";
import { burstAt } from "@/components/dtx/festive/GoldBurstOverlay";

const PLACEHOLDER = ["🎰", "🎰", "🎰"];

export default function SlotsGame() {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [reels, setReels] = useState<string[]>(PLACEHOLDER);
  const [spinning, setSpinning] = useState(false);
  const [lastWin, setLastWin] = useState<boolean | null>(null);
  const [winAmount, setWinAmount] = useState<number | null>(null);
  const [outcomeKey, setOutcomeKey] = useState(0);

  useEffect(() => { fetchBalance(); }, [fetchBalance]);

  const handleSpin = async () => {
    setSpinning(true);
    try {
      const res = await placeBet("slots", parseFloat(betAmount), {});
      setTimeout(() => {
        if (res?.success) {
          setReels(res.result.reels);
          if (res.is_win) {
            playWin(); toast.success(`Won ${res.payout.toFixed(2)} USDT @ ${res.multiplier}x!`);
            setLastWin(true); setWinAmount(res.payout);
            // Jackpot: trigger full-screen gold burst on big multipliers
            if (res.multiplier >= 50) {
              burstAt(window.innerWidth / 2, window.innerHeight / 2);
              setTimeout(() => burstAt(window.innerWidth / 2, window.innerHeight / 2), 200);
              setTimeout(() => burstAt(window.innerWidth / 2, window.innerHeight / 2), 400);
            }
          } else {
            playLoss(); toast.error("No match — try again");
            setLastWin(false); setWinAmount(null);
          }
          setOutcomeKey((k) => k + 1);
        }
        setSpinning(false);
      }, 800);
    } catch (e: any) { toast.error(e.message); setSpinning(false); }
  };

  return (
    <div
      key={`slots-${outcomeKey}`}
      data-result={lastWin === null ? undefined : lastWin ? "win" : "loss"}
      className="dtx-luxury-card rounded-2xl overflow-hidden"
    >
      <div className="flex items-center gap-3 p-5 border-b border-dtx-border">
        <Sparkles className="h-5 w-5 text-dtx-mint" />
        <h2 className="font-display font-bold text-dtx-text">Slots</h2>
      </div>
      <div className="p-5 space-y-5">
        <div className="grid grid-cols-3 gap-3 bg-dtx-bg/50 rounded-xl p-6 ring-1 ring-dtx-border">
          {reels.map((s, i) => (
            <div key={i} className={`h-24 grid place-items-center text-5xl bg-dtx-panel rounded-lg ring-1 ring-dtx-mint/20 ${spinning ? "animate-pulse" : ""}`}>
              {spinning ? "🎲" : s}
            </div>
          ))}
        </div>
        {winAmount !== null && lastWin && (
          <div className="text-center">
            <span className="win-pop text-3xl font-extrabold tabular-nums">+{winAmount.toFixed(2)} USDT</span>
          </div>
        )}
        <div className="text-xs text-dtx-muted text-center">3-of-a-kind: 5x–100x · 2-of-a-kind: 1.5x</div>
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
