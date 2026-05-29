import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import { ArrowUp, ArrowDown, CreditCard } from "lucide-react";
import { playWin, playLoss, playBetPlaced, playCashout } from "@/lib/sounds";
import QuickBetChips from "@/components/casino/QuickBetChips";


const CARD_SUITS = ["♠", "♥", "♦", "♣"];
const CARD_VALUES = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function getCardDisplay(value: number) {
  const suit = CARD_SUITS[Math.floor((value - 1) / 13)];
  const rank = CARD_VALUES[(value - 1) % 13];
  const isRed = suit === "♥" || suit === "♦";
  return { suit, rank, isRed };
}

export default function HiloGame() {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [currentCard, setCurrentCard] = useState<number | null>(null);
  const [revealedCard, setRevealedCard] = useState<number | null>(null);
  const [multiplier, setMultiplier] = useState(1);
  const [history, setHistory] = useState<number[]>([]);
  const [guessing, setGuessing] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [lastWin, setLastWin] = useState<boolean | null>(null);
  const [winAmount, setWinAmount] = useState<number | null>(null);
  const [outcomeKey, setOutcomeKey] = useState(0);
  const [idleCard, setIdleCard] = useState(1);

  useEffect(() => { fetchBalance(); }, [fetchBalance]);

  // Cinematic idle: cards keep cycling between rounds
  useEffect(() => {
    if (sessionId) return;
    const id = setInterval(() => {
      setIdleCard(1 + Math.floor(Math.random() * 52));
    }, 1600);
    return () => clearInterval(id);
  }, [sessionId]);

  const startGame = async () => {
    try {
      playBetPlaced();
      const res = await placeBet("hilo", parseFloat(betAmount));
      if (res?.success) {
        setSessionId(res.session_id);
        setCurrentCard(res.result.starting_card);
        setHistory([res.result.starting_card]);
        setMultiplier(1);
        setGameOver(false);
        setRevealedCard(null);
        setLastWin(null); setWinAmount(null);
      } else toast.error(res?.error || "Failed to start");
    } catch (e: any) { toast.error(e.message); }
  };

  const guess = async (direction: "higher" | "lower") => {
    if (!sessionId) return;
    setGuessing(true);
    try {
      const { data, error } = await (await import("@/integrations/supabase/client")).supabase.functions.invoke("place-bet", {
        body: { game_type: "hilo_guess", bet_amount: 0, game_params: { session_id: sessionId, guess: direction } },
      });
      if (error) throw error;
      if (data?.success) {
        setRevealedCard(data.result.next_card);
        setTimeout(() => {
          if (data.result.correct) {
            playWin();
            setCurrentCard(data.result.next_card);
            setHistory((prev) => [...prev, data.result.next_card]);
            setMultiplier(data.result.current_multiplier);
            setRevealedCard(null);
          } else {
            playLoss();
            setGameOver(true);
            setLastWin(false); setWinAmount(null); setOutcomeKey((k) => k + 1);
            toast.error(`Wrong! Card was ${getCardDisplay(data.result.next_card).rank}${getCardDisplay(data.result.next_card).suit}`);
          }
        }, 600);
      } else toast.error(data?.error || "Guess failed");
    } catch (e: any) { toast.error(e.message); }
    setGuessing(false);
  };

  const cashout = async () => {
    if (!sessionId) return;
    try {
      const { data, error } = await (await import("@/integrations/supabase/client")).supabase.functions.invoke("place-bet", {
        body: { game_type: "hilo_cashout", bet_amount: 0, game_params: { session_id: sessionId } },
      });
      if (error) throw error;
      if (data?.success) {
        playCashout();
        toast.success(`Cashed out ${data.payout.toFixed(2)} USDT at ${multiplier.toFixed(2)}x!`);
        setLastWin(true); setWinAmount(data.payout); setOutcomeKey((k) => k + 1);
        setSessionId(null);
        setCurrentCard(null);
        setHistory([]);
        setGameOver(false);
        await fetchBalance();
      }
    } catch (e: any) { toast.error(e.message); }
  };

  const card = currentCard ? getCardDisplay(currentCard) : null;
  const revealed = revealedCard ? getCardDisplay(revealedCard) : null;
  const inGame = sessionId && !gameOver;

  return (
    <div
      key={`hilo-${outcomeKey}`}
      data-result={lastWin === null ? undefined : lastWin ? "win" : "loss"}
      className="casino-glass rounded-2xl overflow-hidden"
    >
      <div className="flex items-center gap-3 p-5 border-b border-casino-border">
        <CreditCard className="h-5 w-5 casino-neon-text" />
        <h2 className="font-bold text-white">Hi-Lo</h2>
        {inGame && (
          <span className="ml-auto text-sm font-bold casino-neon-text">{multiplier.toFixed(2)}x</span>
        )}
      </div>

      <div className="p-5 space-y-5">
        {/* Card display */}
        <div className="flex items-center justify-center gap-4 h-48">
          {/* History cards */}
          <div className="flex gap-1 overflow-hidden max-w-[100px]">
            {history.slice(-3, -1).map((c, i) => {
              const d = getCardDisplay(c);
              return (
                <div key={i} className="w-10 h-14 rounded-lg bg-casino-surface border border-casino-border flex flex-col items-center justify-center text-xs opacity-50">
                  <span className={d.isRed ? "text-[hsl(1,83%,63%)]" : "text-white"}>{d.rank}</span>
                  <span className={d.isRed ? "text-[hsl(1,83%,63%)]" : "text-muted-foreground"}>{d.suit}</span>
                </div>
              );
            })}
          </div>

          {/* Current card */}
          {card ? (
            <div
              key={currentCard}
              className={`w-24 h-36 rounded-xl flex flex-col items-center justify-center text-3xl font-bold shadow-lg animate-scale-in ${
                gameOver
                  ? "bg-[hsl(1,83%,63%/0.1)] border-2 border-[hsl(1,83%,63%/0.4)]"
                  : "bg-casino-surface border-2 border-[hsl(var(--casino-neon)/0.3)]"
              }`}
            >
              <span className={card.isRed ? "text-[hsl(1,83%,63%)]" : "text-white"}>{card.rank}</span>
              <span className={`text-xl ${card.isRed ? "text-[hsl(1,83%,63%)]" : "text-muted-foreground"}`}>{card.suit}</span>
            </div>
          ) : (
            (() => {
              const d = getCardDisplay(idleCard);
              return (
                <div
                  key={`idle-${idleCard}`}
                  className="w-24 h-36 rounded-xl bg-casino-surface border-2 border-[hsl(var(--casino-neon)/0.2)] flex flex-col items-center justify-center text-3xl font-bold shadow-lg opacity-85 animate-fade-in"
                >
                  <span className={d.isRed ? "text-[hsl(1,83%,63%)]" : "text-white"}>{d.rank}</span>
                  <span className={`text-xl ${d.isRed ? "text-[hsl(1,83%,63%)]" : "text-muted-foreground"}`}>{d.suit}</span>
                </div>
              );
            })()
          )}

          {/* Revealed next card */}
          {revealed && (
            <div className="w-24 h-36 rounded-xl bg-casino-surface border-2 border-casino-border flex flex-col items-center justify-center text-3xl font-bold animate-scale-in">
              <span className={revealed.isRed ? "text-[hsl(1,83%,63%)]" : "text-white"}>{revealed.rank}</span>
              <span className={`text-xl ${revealed.isRed ? "text-[hsl(1,83%,63%)]" : "text-muted-foreground"}`}>{revealed.suit}</span>
            </div>
          )}
        </div>

        {/* Streak */}
        {history.length > 1 && (
          <div className="text-center text-sm text-muted-foreground">
            Streak: <span className="font-bold text-white">{history.length - 1}</span> correct
          </div>
        )}

        {winAmount !== null && lastWin && (
          <div className="text-center">
            <span className="win-pop text-2xl font-extrabold tabular-nums">+{winAmount.toFixed(2)} USDT</span>
          </div>
        )}

        {inGame ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Button
                onClick={() => guess("higher")}
                disabled={guessing}
                className="h-12 bg-[hsl(150,60%,40%)] hover:bg-[hsl(150,60%,35%)] text-white font-bold text-base gap-2"
              >
                <ArrowUp className="h-5 w-5" /> Higher
              </Button>
              <Button
                onClick={() => guess("lower")}
                disabled={guessing}
                className="h-12 bg-[hsl(1,83%,50%)] hover:bg-[hsl(1,83%,45%)] text-white font-bold text-base gap-2"
              >
                <ArrowDown className="h-5 w-5" /> Lower
              </Button>
            </div>
            {multiplier > 1 && (
              <Button onClick={cashout} variant="outline" className="w-full h-10 border-[hsl(var(--casino-neon)/0.3)] text-casino-neon hover:bg-[hsl(var(--casino-neon)/0.1)] font-bold">
                Cashout {(parseFloat(betAmount) * multiplier).toFixed(2)} USDT ({multiplier.toFixed(2)}x)
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <QuickBetChips value={betAmount} onChange={setBetAmount} disabled={loading} />
            <div className="flex gap-2">
              <Input type="number" value={betAmount} onChange={(e) => setBetAmount(e.target.value)} min={0.1} step={0.1}
                className="flex-1 bg-casino-surface border-casino-border text-white" />
              <Button onClick={() => setBetAmount((parseFloat(betAmount) / 2).toFixed(2))} variant="outline" size="sm"
                className="border-casino-border bg-casino-surface text-[hsl(0,0%,55%)] hover:text-white">½</Button>
              <Button onClick={() => setBetAmount((parseFloat(betAmount) * 2).toFixed(2))} variant="outline" size="sm"
                className="border-casino-border bg-casino-surface text-[hsl(0,0%,55%)] hover:text-white">2x</Button>
            </div>
            <Button onClick={startGame} disabled={loading} className="juicy-btn w-full casino-neon-gradient text-black font-semibold h-11 hover:opacity-90">
              {gameOver ? `Play Again — ${betAmount} USDT` : `Deal — ${betAmount} USDT`}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
