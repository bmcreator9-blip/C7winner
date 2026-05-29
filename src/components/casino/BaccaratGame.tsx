import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { Crown } from "lucide-react";
import { playWin, playLoss } from "@/lib/sounds";

const SUITS = ["♠", "♥", "♦", "♣"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function Card({ c }: { c: number }) {
  const suit = SUITS[Math.floor(c / 13)];
  const rank = RANKS[c % 13];
  const red = suit === "♥" || suit === "♦";
  return (
    <div className={`w-12 h-16 rounded bg-white shadow flex flex-col items-center justify-center font-bold ${red ? "text-red-600" : "text-zinc-900"}`}>
      <div className="text-sm leading-none">{rank}</div>
      <div className="text-base leading-none">{suit}</div>
    </div>
  );
}

const SIDES = [
  { value: "player", label: "Player", mult: "2x" },
  { value: "banker", label: "Banker", mult: "1.95x" },
  { value: "tie", label: "Tie", mult: "9x" },
] as const;

export default function BaccaratGame() {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [side, setSide] = useState<"player" | "banker" | "tie">("player");
  const [hand, setHand] = useState<{ player: number[]; banker: number[]; pt: number; bt: number; winner: string } | null>(null);
  const [dealing, setDealing] = useState(false);
  const [lastWin, setLastWin] = useState<boolean | null>(null);
  const [winAmount, setWinAmount] = useState<number | null>(null);
  const [outcomeKey, setOutcomeKey] = useState(0);
  const [idleHand, setIdleHand] = useState<{ player: number[]; banker: number[] }>({ player: [0, 12], banker: [25, 38] });

  useEffect(() => { fetchBalance(); }, [fetchBalance]);

  // Cinematic idle: cycle demo hands between rounds
  useEffect(() => {
    if (dealing || hand) return;
    const rand = () => Math.floor(Math.random() * 52);
    const tick = () => setIdleHand({
      player: [rand(), rand(), ...(Math.random() > 0.6 ? [rand()] : [])],
      banker: [rand(), rand(), ...(Math.random() > 0.6 ? [rand()] : [])],
    });
    tick();
    const id = setInterval(tick, 2600);
    return () => clearInterval(id);
  }, [dealing, hand]);

  const handleDeal = async () => {
    setDealing(true);
    try {
      const res = await placeBet("baccarat", parseFloat(betAmount), { side });
      setTimeout(() => {
        if (res?.success) {
          setHand({
            player: res.result.player, banker: res.result.banker,
            pt: res.result.player_total, bt: res.result.banker_total, winner: res.result.winner,
          });
          if (res.is_win) { playWin(); toast.success(`${res.result.winner.toUpperCase()} wins — Won ${res.payout.toFixed(2)} USDT!`); setLastWin(true); setWinAmount(res.payout); }
          else { playLoss(); toast.error(`${res.result.winner.toUpperCase()} wins · ${res.result.player_total} vs ${res.result.banker_total}`); setLastWin(false); setWinAmount(null); }
          setOutcomeKey((k) => k + 1);
        }
        setDealing(false);
      }, 600);
    } catch (e: any) { toast.error(e.message); setDealing(false); }
  };

  return (
    <div
      key={`bac-${outcomeKey}`}
      data-result={lastWin === null ? undefined : lastWin ? "win" : "loss"}
      className="dtx-luxury-card rounded-2xl overflow-hidden"
    >
      <div className="flex items-center gap-3 p-5 border-b border-dtx-border">
        <Crown className="h-5 w-5 text-dtx-mint" />
        <h2 className="font-display font-bold text-dtx-text">Baccarat</h2>
      </div>
      <div className="p-5 space-y-5">
        <div className="bg-dtx-bg/50 rounded-xl p-6 ring-1 ring-dtx-border min-h-[180px]">
          {hand ? (
            <div className="grid grid-cols-2 gap-6">
              <div>
                <div className="text-xs text-dtx-muted mb-2">Player · {hand.pt}</div>
                <div className="flex gap-2 flex-wrap">{hand.player.map((c, i) => <Card key={i} c={c} />)}</div>
              </div>
              <div>
                <div className="text-xs text-dtx-muted mb-2">Banker · {hand.bt}</div>
                <div className="flex gap-2 flex-wrap">{hand.banker.map((c, i) => <Card key={i} c={c} />)}</div>
              </div>
            </div>
          ) : (
            <div key={`idle-${idleHand.player.join(",")}`} className="grid grid-cols-2 gap-6 animate-fade-in opacity-70">
              <div>
                <div className="text-xs text-dtx-muted mb-2">Player</div>
                <div className="flex gap-2 flex-wrap">{idleHand.player.map((c, i) => <Card key={i} c={c} />)}</div>
              </div>
              <div>
                <div className="text-xs text-dtx-muted mb-2">Banker</div>
                <div className="flex gap-2 flex-wrap">{idleHand.banker.map((c, i) => <Card key={i} c={c} />)}</div>
              </div>
              <div className="col-span-2 text-center text-[10px] uppercase tracking-widest text-dtx-muted">
                {dealing ? "Dealing..." : "Live demo · pick a side and deal"}
              </div>
            </div>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {SIDES.map((s) => (
            <button key={s.value} onClick={() => setSide(s.value)} disabled={dealing}
              className={`py-3 rounded-lg text-sm font-semibold transition-all ${
                side === s.value
                  ? "bg-dtx-mint text-dtx-bg ring-2 ring-dtx-mint-bright"
                  : "bg-dtx-panel-2 text-dtx-text hover:bg-dtx-panel border border-dtx-border"
              }`}>
              <div>{s.label}</div>
              <div className="text-[10px] opacity-70">{s.mult}</div>
            </button>
          ))}
        </div>
        {winAmount !== null && lastWin && (
          <div className="text-center">
            <span className="win-pop text-2xl font-extrabold tabular-nums">+{winAmount.toFixed(2)} USDT</span>
          </div>
        )}
        <QuickBetChips value={betAmount} onChange={setBetAmount} disabled={dealing} />
        <Input type="number" value={betAmount} onChange={(e) => setBetAmount(e.target.value)} min={0.1} step={0.1}
          className="bg-dtx-panel-2 border-dtx-border text-dtx-text" disabled={dealing} />
        <Button onClick={handleDeal} disabled={loading || dealing} className="juicy-btn w-full bg-dtx-mint text-dtx-bg hover:bg-dtx-mint-bright h-11 font-semibold">
          {dealing ? "Dealing..." : `Deal — ${betAmount} USDT`}
        </Button>
      </div>
    </div>
  );
}
