import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import DtxButton from "@/components/ui/DtxButton";
import { Confetti } from "@/components/dtx/Confetti";

type Mode = "reels" | "cards";

const RAINBOW = ["#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#00c7be", "#007aff", "#af52de"];

export default function UonoSlotWinnerPage() {
  const nav = useNavigate();
  const { balance, loading, placeBet, fetchBalance } = useCasinoGame();
  const [mode, setMode] = useState<Mode>("reels");
  const [bet, setBet] = useState<number>(1);
  const [reels, setReels] = useState<string[]>(["?", "?", "?"]);
  const [spinning, setSpinning] = useState(false);
  const [flipped, setFlipped] = useState<number | null>(null);
  const [cardResult, setCardResult] = useState<{ cards: number[]; pick: number; isWin: boolean } | null>(null);
  const [lastWin, setLastWin] = useState<number>(0);
  const [confetti, setConfetti] = useState(false);

  async function spin() {
    if (loading || spinning) return;
    setSpinning(true);
    setLastWin(0);
    // visual reel cycling
    const cycle = setInterval(() => {
      setReels([0,1,2].map(() => "♥♦♣♠★◆✦"[Math.floor(Math.random()*7)]));
    }, 70);
    try {
      const res: any = await placeBet("uono_reels", bet, {});
      const finalReels: string[] = res?.result?.reels ?? ["?","?","?"];
      setTimeout(() => {
        clearInterval(cycle);
        setReels(finalReels);
        setSpinning(false);
        if (res?.payout > 0) {
          setLastWin(res.payout);
          setConfetti(true);
          toast.success(`WIN! +${res.payout.toFixed(2)} USDT (${res.multiplier}x)`);
          setTimeout(() => setConfetti(false), 2200);
        } else {
          toast("No match — try again");
        }
        fetchBalance();
      }, 1200);
    } catch (e: any) {
      clearInterval(cycle);
      setSpinning(false);
      if (e?.code !== "INSUFFICIENT_BALANCE") toast.error(e?.message || "Spin failed");
    }
  }

  async function flipCard(idx: number) {
    if (loading || flipped !== null) return;
    setFlipped(idx);
    setLastWin(0);
    try {
      const res: any = await placeBet("uono_cards", bet, { pick: idx });
      const r = res?.result ?? { cards: [], pick: idx, isWin: false };
      setCardResult({ cards: r.cards, pick: idx, isWin: r.isWin });
      if (res?.payout > 0) {
        setLastWin(res.payout);
        setConfetti(true);
        toast.success(`MATCH! +${res.payout.toFixed(2)} USDT`);
        setTimeout(() => setConfetti(false), 2200);
      } else {
        toast("Not a winning card");
      }
      fetchBalance();
    } catch (e: any) {
      setFlipped(null);
      if (e?.code !== "INSUFFICIENT_BALANCE") toast.error(e?.message || "Flip failed");
    }
  }

  function resetCards() { setFlipped(null); setCardResult(null); setLastWin(0); }

  return (
    <div className="min-h-screen" style={{
      background: "radial-gradient(circle at 20% 0%, #2d0a3d 0%, #050010 60%, #000 100%)",
      color: "#fff",
    }}>
      {confetti && <Confetti />}

      {/* Header */}
      <div className="sticky top-0 z-20 backdrop-blur-md" style={{ background: "rgba(10,5,20,0.7)", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
        <div className="flex items-center justify-between px-4 h-14">
          <button onClick={() => nav(-1)} className="p-2 rounded-lg hover:bg-white/5">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="text-center">
            <div className="font-syne font-bold text-lg" style={{
              background: "linear-gradient(90deg,#ff3b30,#ffcc00,#34c759,#007aff,#af52de)",
              WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
            }}>UONO Slot Winner</div>
            <div className="text-[10px] opacity-60 -mt-0.5">Spin · Flip · Win</div>
          </div>
          <div className="text-right">
            <div className="text-[10px] opacity-60">Balance</div>
            <div className="font-mono font-bold text-sm">${balance.toFixed(2)}</div>
          </div>
        </div>
      </div>

      {/* Mode tabs */}
      <div className="flex gap-2 p-4">
        {(["reels","cards"] as Mode[]).map((m) => (
          <button key={m} onClick={() => { setMode(m); resetCards(); }}
            className="flex-1 py-2.5 rounded-xl font-bold uppercase tracking-wider text-sm transition-all"
            style={{
              background: mode === m ? "linear-gradient(135deg,#ff3b30,#af52de)" : "rgba(255,255,255,0.05)",
              border: `1px solid ${mode === m ? "transparent" : "rgba(255,255,255,0.1)"}`,
              color: "#fff",
            }}>
            {m === "reels" ? "🎰 Spin Reels" : "🃏 Flip Cards"}
          </button>
        ))}
      </div>

      {/* Game area */}
      <div className="px-4">
        {mode === "reels" ? (
          <div className="rounded-3xl p-6" style={{
            background: "linear-gradient(180deg,rgba(255,255,255,0.06),rgba(255,255,255,0.02))",
            border: "1px solid rgba(255,255,255,0.1)",
            boxShadow: "0 20px 60px rgba(175,82,222,0.25)",
          }}>
            <div className="grid grid-cols-3 gap-3">
              {reels.map((s, i) => (
                <div key={i} className="aspect-[3/4] rounded-2xl flex items-center justify-center text-6xl font-bold transition-transform"
                  style={{
                    background: `linear-gradient(135deg, ${RAINBOW[i*2 % 7]}33, ${RAINBOW[(i*2+3) % 7]}55)`,
                    border: `2px solid ${RAINBOW[i % 7]}`,
                    boxShadow: `0 8px 24px ${RAINBOW[i % 7]}44, inset 0 1px 0 rgba(255,255,255,0.2)`,
                    transform: spinning ? `translateY(${Math.sin(Date.now()/100+i)*4}px)` : "none",
                    color: "#fff",
                    textShadow: "0 2px 8px rgba(0,0,0,0.5)",
                  }}>
                  {s}
                </div>
              ))}
            </div>
            {lastWin > 0 && (
              <div className="mt-4 text-center font-syne font-bold text-2xl" style={{ color: "#FFCC00", textShadow: "0 0 16px #FFCC0088" }}>
                +${lastWin.toFixed(2)} 🎉
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-3xl p-6" style={{
            background: "linear-gradient(180deg,rgba(255,255,255,0.06),rgba(255,255,255,0.02))",
            border: "1px solid rgba(255,255,255,0.1)",
            boxShadow: "0 20px 60px rgba(255,59,48,0.25)",
          }}>
            <div className="text-center text-xs opacity-70 mb-3">Pick one of 4 cards — match a winner!</div>
            <div className="grid grid-cols-2 gap-3">
              {[0,1,2,3].map((i) => {
                const isFlipped = flipped !== null && (cardResult ? cardResult.cards.includes(i) || i === cardResult.pick : i === flipped);
                const isWinning = cardResult?.cards.includes(i);
                const isPick = cardResult?.pick === i;
                return (
                  <button key={i} onClick={() => flipCard(i)} disabled={flipped !== null || loading}
                    className="aspect-[3/4] rounded-2xl text-4xl font-bold transition-all duration-500"
                    style={{
                      background: isFlipped
                        ? (isWinning ? "linear-gradient(135deg,#34c759,#00c7be)" : "linear-gradient(135deg,#3a3a4a,#1a1a2a)")
                        : `linear-gradient(135deg, ${RAINBOW[i % 7]}, ${RAINBOW[(i+3) % 7]})`,
                      border: `2px solid ${isPick ? "#FFCC00" : "rgba(255,255,255,0.15)"}`,
                      transform: isFlipped ? "rotateY(0deg)" : "rotateY(0deg)",
                      boxShadow: isPick ? "0 0 24px #FFCC0088" : `0 6px 20px ${RAINBOW[i % 7]}55`,
                      color: "#fff", textShadow: "0 2px 8px rgba(0,0,0,0.6)",
                      cursor: flipped !== null ? "default" : "pointer",
                    }}>
                    {isFlipped ? (isWinning ? "✨" : "✕") : "?"}
                  </button>
                );
              })}
            </div>
            {cardResult && (
              <div className="mt-4 text-center">
                {lastWin > 0 ? (
                  <div className="font-syne font-bold text-2xl" style={{ color: "#FFCC00", textShadow: "0 0 16px #FFCC0088" }}>
                    +${lastWin.toFixed(2)} 🎉
                  </div>
                ) : (
                  <div className="opacity-70">Better luck next time</div>
                )}
                <DtxButton variant="secondary" onClick={resetCards} className="mt-3">Play Again</DtxButton>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bet bar */}
      <div className="px-4 mt-5 pb-8">
        <div className="rounded-2xl p-4" style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)" }}>
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs opacity-70 uppercase tracking-wider">Bet Amount (USDT)</span>
            <div className="flex gap-1">
              {[1, 5, 10, 50].map((v) => (
                <button key={v} onClick={() => setBet(v)}
                  className="px-2.5 py-1 rounded-md text-xs font-bold"
                  style={{ background: bet === v ? "#ff3b30" : "rgba(255,255,255,0.08)", color: "#fff" }}>
                  {v}
                </button>
              ))}
            </div>
          </div>
          <input type="number" min={0.1} step={0.1} value={bet}
            onChange={(e) => setBet(Math.max(0.1, Number(e.target.value) || 0))}
            className="w-full bg-black/40 rounded-lg px-3 py-2.5 font-mono text-lg outline-none border border-white/10 focus:border-pink-500 mb-3"/>
          {mode === "reels" ? (
            <DtxButton variant="primary" onClick={spin} disabled={loading || spinning} className="w-full">
              {spinning ? <Loader2 className="animate-spin h-5 w-5" /> : `🎰 Spin — ${bet} USDT`}
            </DtxButton>
          ) : (
            <div className="text-center text-xs opacity-60">Tap a card above to flip & bet {bet} USDT</div>
          )}
        </div>
      </div>
    </div>
  );
}
