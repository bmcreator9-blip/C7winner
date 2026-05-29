import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { playWin, playLoss } from "@/lib/sounds";
import { burstAt } from "@/components/dtx/festive/GoldBurstOverlay";

// Themed symbol set (visual only). Backend returns 3 emoji from a shared pool;
// we map any returned symbol to a themed one and fill 5×3 reels.
const APE_SYMBOLS = ["🐵", "🍌", "👑", "💎", "🔔", "A", "K", "Q", "J", "10"];
const ROWS = 3;
const REELS = 5;

function randSym() {
  return APE_SYMBOLS[Math.floor(Math.random() * APE_SYMBOLS.length)];
}
function randomGrid(): string[][] {
  return Array.from({ length: REELS }, () => Array.from({ length: ROWS }, randSym));
}

export default function WildApeSlot() {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [grid, setGrid] = useState<string[][]>(() => randomGrid());
  const [spinning, setSpinning] = useState(false);
  const [winAmount, setWinAmount] = useState<number | null>(null);
  const [lastWin, setLastWin] = useState<boolean | null>(null);

  useEffect(() => { fetchBalance(); }, [fetchBalance]);

  const ways = useMemo(() => 2304, []);

  const handleSpin = async () => {
    if (spinning || loading) return;
    setSpinning(true);
    setWinAmount(null);
    setLastWin(null);

    // Immediate visual spin
    const spinTicker = setInterval(() => setGrid(randomGrid()), 80);

    try {
      const res = await placeBet("slots", parseFloat(betAmount), {});
      setTimeout(() => {
        clearInterval(spinTicker);
        if (res?.success) {
          // Place backend reels on middle row across reels 2,3,4 — others cosmetic
          const g = randomGrid();
          const backendReels: string[] = Array.isArray(res.result?.reels) ? res.result.reels : [];
          const middle = Math.floor(ROWS / 2);
          backendReels.slice(0, 3).forEach((s, i) => {
            g[i + 1][middle] = s === "🎰" ? "🐵" : s;
          });
          setGrid(g);

          if (res.is_win) {
            playWin();
            setLastWin(true);
            setWinAmount(res.payout);
            toast.success(`Won ${res.payout.toFixed(2)} USDT @ ${res.multiplier}x!`);
            if (res.multiplier >= 25) {
              burstAt(window.innerWidth / 2, window.innerHeight / 2);
              setTimeout(() => burstAt(window.innerWidth / 2, window.innerHeight / 2), 220);
            }
          } else {
            playLoss();
            setLastWin(false);
            toast.error("No match — spin again");
          }
        }
        setSpinning(false);
      }, 900);
    } catch (e: any) {
      clearInterval(spinTicker);
      toast.error(e.message ?? "Spin failed");
      setSpinning(false);
    }
  };

  return (
    <div className="dtx-luxury-card rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-dtx-border flex items-center justify-between">
        <div>
          <h2 className="font-display font-bold text-dtx-text text-lg">Wild Ape</h2>
          <div className="text-[11px] uppercase tracking-widest text-dtx-muted">{ways.toLocaleString()} Ways</div>
        </div>
        <div className="text-2xl">🐵</div>
      </div>

      <div className="p-4 space-y-4">
        <div
          className="grid grid-cols-5 gap-1.5 p-3 rounded-xl ring-1 ring-dtx-mint/20"
          style={{
            background:
              "radial-gradient(circle at 50% 0%, rgba(255,141,42,0.18), transparent 60%), linear-gradient(180deg, #0d1410 0%, #0a0a0a 100%)",
          }}
        >
          {grid.map((reel, ri) => (
            <div key={ri} className="flex flex-col gap-1.5">
              {reel.map((sym, si) => (
                <div
                  key={si}
                  className={`aspect-square grid place-items-center text-2xl sm:text-3xl rounded-md bg-dtx-panel ring-1 ring-dtx-border ${
                    spinning ? "animate-pulse" : ""
                  }`}
                  style={{
                    boxShadow:
                      si === 1 && !spinning && lastWin
                        ? "0 0 14px rgba(255,204,0,0.55), inset 0 0 8px rgba(255,204,0,0.3)"
                        : undefined,
                  }}
                >
                  {sym}
                </div>
              ))}
            </div>
          ))}
        </div>

        {winAmount !== null && lastWin && (
          <div className="text-center">
            <span className="win-pop text-3xl font-extrabold tabular-nums" style={{ color: "var(--uono-gold, #ffcc00)" }}>
              +{winAmount.toFixed(2)} USDT
            </span>
          </div>
        )}

        <div className="text-[11px] text-dtx-muted text-center uppercase tracking-wider">
          Ring Increasing Multiplier · Wilds Lock & Pay
        </div>

        <QuickBetChips value={betAmount} onChange={setBetAmount} disabled={spinning} />
        <Input
          type="number"
          value={betAmount}
          onChange={(e) => setBetAmount(e.target.value)}
          min={0.1}
          step={0.1}
          className="bg-dtx-panel-2 border-dtx-border text-dtx-text"
          disabled={spinning}
        />
        <Button
          onClick={handleSpin}
          disabled={loading || spinning}
          className="juicy-btn w-full h-12 font-bold tracking-wide"
          style={{ background: "var(--uono-accent, #ff8d2a)", color: "#0a0a0a" }}
        >
          {spinning ? "SPINNING…" : `SPIN — ${betAmount} USDT`}
        </Button>
      </div>
    </div>
  );
}
