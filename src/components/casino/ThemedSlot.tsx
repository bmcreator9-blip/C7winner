import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { playWin, playLoss } from "@/lib/sounds";
import { burstAt } from "@/components/dtx/festive/GoldBurstOverlay";

export interface SlotTheme {
  title: string;
  symbols: string[];
  bgGradient: string;
  accentColor: string;
  maxWin: string;
  icon: string;
  ways?: number;
  tagline?: string;
}

const ROWS = 3;
const REELS = 5;

function randSym(symbols: string[]) { return symbols[Math.floor(Math.random() * symbols.length)]; }
function randomGrid(symbols: string[]): string[][] {
  return Array.from({ length: REELS }, () => Array.from({ length: ROWS }, () => randSym(symbols)));
}

export default function ThemedSlot({ theme }: { theme: SlotTheme }) {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [grid, setGrid] = useState<string[][]>(() => randomGrid(theme.symbols));
  const [spinning, setSpinning] = useState(false);
  const [winAmount, setWinAmount] = useState<number | null>(null);
  const [lastWin, setLastWin] = useState<boolean | null>(null);

  useEffect(() => { fetchBalance(); }, [fetchBalance]);
  useEffect(() => { setGrid(randomGrid(theme.symbols)); }, [theme]);

  const ways = useMemo(() => theme.ways ?? 2304, [theme]);

  const handleSpin = async () => {
    if (spinning || loading) return;
    setSpinning(true);
    setWinAmount(null);
    setLastWin(null);
    const ticker = setInterval(() => setGrid(randomGrid(theme.symbols)), 80);
    try {
      const res = await placeBet("slots", parseFloat(betAmount), {});
      setTimeout(() => {
        clearInterval(ticker);
        if (res?.success) {
          const g = randomGrid(theme.symbols);
          if (res.is_win) {
            const winSym = randSym(theme.symbols.slice(0, 3));
            const middle = Math.floor(ROWS / 2);
            for (let i = 1; i <= 3; i++) g[i][middle] = winSym;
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
          }
          setGrid(g);
        }
        setSpinning(false);
      }, 900);
    } catch (e: any) {
      clearInterval(ticker);
      toast.error(e.message ?? "Spin failed");
      setSpinning(false);
    }
  };

  return (
    <div className="relative rounded-2xl overflow-hidden" style={{ border: `1px solid ${theme.accentColor}44`, background: theme.bgGradient }}>
      <div className="absolute top-3 right-3 z-10 px-2.5 py-1 rounded-full text-[10px] font-black tracking-wider"
        style={{ background: "rgba(255,204,0,0.15)", border: "1px solid #ffcc00", color: "#ffcc00" }}>
        MAX WIN {theme.maxWin}
      </div>

      <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: `${theme.accentColor}33` }}>
        <div>
          <h2 className="font-display font-bold text-lg text-white">{theme.title}</h2>
          <div className="text-[11px] uppercase tracking-widest text-white/60">
            {theme.tagline ?? `${ways.toLocaleString()} Ways`}
          </div>
        </div>
        <div className="text-2xl" style={{ filter: `drop-shadow(0 0 12px ${theme.accentColor})` }}>{theme.icon}</div>
      </div>

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-5 gap-1.5 p-3 rounded-xl"
          style={{
            background: `radial-gradient(circle at 50% 0%, ${theme.accentColor}22, transparent 60%), rgba(0,0,0,0.55)`,
            border: `1px solid ${theme.accentColor}33`,
          }}>
          {grid.map((reel, ri) => (
            <div key={ri} className="flex flex-col gap-1.5">
              {reel.map((sym, si) => (
                <div key={si}
                  className={`aspect-square grid place-items-center text-2xl sm:text-3xl rounded-md ${spinning ? "animate-pulse" : ""}`}
                  style={{
                    background: "rgba(0,0,0,0.45)",
                    border: `1px solid ${theme.accentColor}33`,
                    boxShadow: si === 1 && !spinning && lastWin
                      ? `0 0 14px ${theme.accentColor}aa, inset 0 0 8px ${theme.accentColor}66` : undefined,
                  }}>
                  {sym}
                </div>
              ))}
            </div>
          ))}
        </div>

        {winAmount !== null && lastWin && (
          <div className="text-center">
            <span className="text-3xl font-extrabold tabular-nums" style={{ color: "#ffcc00" }}>
              +{winAmount.toFixed(2)} USDT
            </span>
          </div>
        )}

        <QuickBetChips value={betAmount} onChange={setBetAmount} disabled={spinning} />
        <Input type="number" value={betAmount} onChange={(e) => setBetAmount(e.target.value)}
          min={0.1} step={0.1} className="bg-black/40 border-white/10 text-white" disabled={spinning} />
        <Button onClick={handleSpin} disabled={loading || spinning}
          className="w-full h-12 font-bold tracking-wide"
          style={{ background: theme.accentColor, color: "#000" }}>
          {spinning ? "SPINNING…" : `SPIN — ${betAmount} USDT`}
        </Button>
      </div>
    </div>
  );
}
