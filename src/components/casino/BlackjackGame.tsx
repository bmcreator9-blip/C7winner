import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { Spade } from "lucide-react";
import { playWin, playLoss } from "@/lib/sounds";

const SUITS = ["♠", "♥", "♦", "♣"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function cardLabel(c: number) {
  const suit = SUITS[Math.floor(c / 13)];
  const rank = RANKS[c % 13];
  return { suit, rank, red: suit === "♥" || suit === "♦" };
}

function Card({ c }: { c: number }) {
  const { suit, rank, red } = cardLabel(c);
  return (
    <div className={`w-14 h-20 rounded-lg bg-white shadow-md flex flex-col items-center justify-center font-bold ${red ? "text-red-600" : "text-zinc-900"}`}>
      <div className="text-lg leading-none">{rank}</div>
      <div className="text-xl leading-none">{suit}</div>
    </div>
  );
}

export default function BlackjackGame() {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [hand, setHand] = useState<{ player: number[]; dealer: number[]; ps: number; ds: number; outcome: string } | null>(null);
  const [dealing, setDealing] = useState(false);
  const [lastWin, setLastWin] = useState<boolean | null>(null);
  const [winAmount, setWinAmount] = useState<number | null>(null);
  const [outcomeKey, setOutcomeKey] = useState(0);
  const [idleHand, setIdleHand] = useState<{ player: number[]; dealer: number[] }>({ player: [0, 12], dealer: [25, 38] });

  useEffect(() => { fetchBalance(); }, [fetchBalance]);

  // Cinematic idle: keep dealing demo hands between rounds
  useEffect(() => {
    if (dealing || hand) return;
    const rand = () => Math.floor(Math.random() * 52);
    const tick = () => setIdleHand({
      player: [rand(), rand(), ...(Math.random() > 0.6 ? [rand()] : [])],
      dealer: [rand(), rand(), ...(Math.random() > 0.7 ? [rand()] : [])],
    });
    tick();
    const id = setInterval(tick, 2600);
    return () => clearInterval(id);
  }, [dealing, hand]);

  const handleDeal = async () => {
    setDealing(true);
    try {
      const res = await placeBet("blackjack", parseFloat(betAmount), {});
      setTimeout(() => {
        if (res?.success) {
          setHand({
            player: res.result.player, dealer: res.result.dealer,
            ps: res.result.player_score, ds: res.result.dealer_score, outcome: res.result.outcome,
          });
          if (res.is_win) { playWin(); toast.success(`${res.result.outcome.toUpperCase()} — Won ${res.payout.toFixed(2)} USDT!`); setLastWin(true); setWinAmount(res.payout); }
          else if (res.result.outcome === "push") { toast.info("Push — bet returned"); setLastWin(null); setWinAmount(null); }
          else { playLoss(); toast.error(`${res.result.outcome.toUpperCase()} — ${res.result.player_score} vs ${res.result.dealer_score}`); setLastWin(false); setWinAmount(null); }
          setOutcomeKey((k) => k + 1);
        }
        setDealing(false);
      }, 600);
    } catch (e: any) { toast.error(e.message); setDealing(false); }
  };

  return (
    <div
      key={`bj-${outcomeKey}`}
      data-result={lastWin === null ? undefined : lastWin ? "win" : "loss"}
      className="dtx-luxury-card rounded-2xl overflow-hidden"
    >
      <div className="flex items-center gap-3 p-5 border-b border-dtx-border">
        <Spade className="h-5 w-5 text-dtx-mint" />
        <h2 className="font-display font-bold text-dtx-text">Blackjack</h2>
        <span className="ml-auto text-[10px] uppercase tracking-widest text-dtx-muted">Auto-play · S17</span>
      </div>
      <div className="p-5 space-y-5">
        <div className="bg-dtx-bg/50 rounded-xl p-6 ring-1 ring-dtx-border space-y-5 min-h-[200px]">
          {hand ? (
            <>
              <div>
                <div className="text-xs text-dtx-muted mb-2">Dealer · {hand.ds}</div>
                <div className="flex gap-2">{hand.dealer.map((c, i) => <Card key={i} c={c} />)}</div>
              </div>
              <div>
                <div className="text-xs text-dtx-muted mb-2">Player · {hand.ps}</div>
                <div className="flex gap-2">{hand.player.map((c, i) => <Card key={i} c={c} />)}</div>
              </div>
            </>
          ) : (
            <div key={`idle-${idleHand.player.join(",")}`} className="space-y-5 animate-fade-in opacity-70">
              <div>
                <div className="text-xs text-dtx-muted mb-2">Dealer</div>
                <div className="flex gap-2">{idleHand.dealer.map((c, i) => <Card key={i} c={c} />)}</div>
              </div>
              <div>
                <div className="text-xs text-dtx-muted mb-2">Player</div>
                <div className="flex gap-2">{idleHand.player.map((c, i) => <Card key={i} c={c} />)}</div>
              </div>
              <div className="text-center text-[10px] uppercase tracking-widest text-dtx-muted">
                {dealing ? "Dealing..." : "Live demo · place a bet to deal real"}
              </div>
            </div>
          )}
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
