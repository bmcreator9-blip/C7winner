import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Coins } from "lucide-react";
import UnoCard from "@/components/cards/UnoCard";
import PlayerSeat from "@/components/cards/PlayerSeat";
import WinModal from "@/components/cards/WinModal";
import { useC7Cards } from "@/hooks/useC7Cards";
import { useDtxBalance } from "@/hooks/useDtxBalance";
import { useDtxStore } from "@/store/dtxStore";
import { C7Card, C7Color, isPlayable } from "@/lib/cards/types";
import UonoBottomNav from "@/components/casino/UonoBottomNav";
import "@/styles/c7cards.css";

const BET_OPTIONS = [1, 5, 10, 25, 100];

export default function C7CardsPage() {
  const navigate = useNavigate();
  useDtxBalance();
  const balance = useDtxStore((s) => s.balance);
  const game = useC7Cards();

  const [bet, setBet] = useState(5);
  const [colorPicker, setColorPicker] = useState<number | null>(null); // hand index awaiting color

  // Auto-clear color picker when game state shifts
  useEffect(() => { setColorPicker(null); }, [game.state?.turn, game.gameId]);

  const myHand = useMemo<C7Card[]>(() => {
    const h = game.state?.hands[0];
    return Array.isArray(h) ? (h as C7Card[]) : [];
  }, [game.state]);

  const isYourTurn = game.state?.turn === 0 && !game.state?.finished;

  function handleCardClick(i: number) {
    if (!isYourTurn || !game.state) return;
    const card = myHand[i];
    if (!isPlayable(card, game.state.discardTop, game.state.activeColor, game.state.pendingDraw)) return;
    if (card.c === "w") { setColorPicker(i); return; }
    void game.play(i);
  }

  function pickColor(c: Exclude<C7Color, "w">) {
    if (colorPicker === null) return;
    void game.play(colorPicker, c);
    setColorPicker(null);
  }

  // ─── Lobby (no game in progress) ───
  if (!game.gameId || !game.state) {
    return (
      <div className="min-h-screen c7c-stage">
        <header className="sticky top-0 z-30 flex items-center gap-2 px-3 py-3 bg-black/40 backdrop-blur-md border-b border-white/10">
          <button onClick={() => navigate("/dtx")} aria-label="Back" className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10">
            <ArrowLeft className="w-4 h-4 text-white" />
          </button>
          <div className="flex-1">
            <div className="text-[10px] tracking-[3px] text-white/50">CASINO</div>
            <h1 className="text-base font-black text-white" style={{ fontFamily: "Syne, sans-serif" }}>C7 CARDS</h1>
          </div>
          <div className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/10 border border-yellow-400/30">
            <Coins className="w-3.5 h-3.5 text-yellow-400" />
            <span className="font-mono font-bold text-sm text-yellow-400">${balance.toFixed(2)}</span>
          </div>
        </header>

        <main className="max-w-md mx-auto px-4 pt-6 pb-28 text-white">
          <div className="text-center mb-6">
            <div className="inline-flex items-center gap-1 mb-3">
              {(["r","b","g","y"] as const).map((c) => (
                <div key={c} className="w-3 h-3 rounded-full" style={{ background: { r:"#ff4d4d",b:"#4d8dff",g:"#4caf50",y:"#ffd64d" }[c] }} />
              ))}
            </div>
            <h2 className="text-3xl font-black mb-2" style={{ fontFamily: "Syne, sans-serif" }}>Play C7 Cards</h2>
            <p className="text-sm text-white/60">Beat 3 bots to win <span className="text-emerald-400 font-bold">3.5×</span> your bet.</p>
          </div>

          <div className="rounded-2xl p-4 mb-4" style={{ background: "rgba(4,16,11,0.6)", border: "1px solid rgba(61,217,166,0.2)" }}>
            <div className="text-[10px] tracking-[3px] text-white/50 mb-2">CHOOSE YOUR BET</div>
            <div className="grid grid-cols-5 gap-2">
              {BET_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  onClick={() => setBet(opt)}
                  className={`py-2 rounded-xl font-black tabular-nums text-sm ${bet === opt ? "ring-2 ring-yellow-400" : ""}`}
                  style={{
                    background: bet === opt ? "linear-gradient(135deg,#FFCC00,#ff8d2a)" : "rgba(255,255,255,0.06)",
                    color: bet === opt ? "#04100B" : "white",
                  }}
                >
                  ${opt}
                </button>
              ))}
            </div>
          </div>

          {game.error && (
            <div className="rounded-xl px-3 py-2 mb-3 bg-red-500/15 border border-red-500/40 text-red-300 text-xs">
              {game.error}
            </div>
          )}

          <button
            onClick={() => game.start(bet)}
            disabled={game.loading || balance < bet}
            className="w-full py-4 rounded-2xl font-black text-lg disabled:opacity-50"
            style={{
              background: "linear-gradient(135deg, #3DD9A6, #2aa37b)",
              color: "#04100B",
              boxShadow: "0 8px 24px rgba(61,217,166,0.4)",
              fontFamily: "Syne, sans-serif",
              letterSpacing: 1,
            }}
          >
            {game.loading ? "Dealing…" : `DEAL — $${bet}`}
          </button>

          {balance < bet && (
            <div className="text-center mt-3 text-xs text-red-300">
              Insufficient balance.{" "}
              <button className="underline" onClick={() => navigate("/dtx/deposit")}>Deposit</button>
            </div>
          )}

          <div className="mt-6 grid grid-cols-2 gap-2 text-[11px] text-white/60">
            <div className="p-3 rounded-xl bg-white/5">
              <div className="font-bold text-white mb-1">House edge</div>
              <div>12.5% — wins pay 3.5× bet</div>
            </div>
            <div className="p-3 rounded-xl bg-white/5">
              <div className="font-bold text-white mb-1">Provably fair</div>
              <div>HMAC-SHA256 deck shuffle, seed revealed after</div>
            </div>
          </div>
        </main>
        <UonoBottomNav />
      </div>
    );
  }

  // ─── Active game ───
  const st = game.state;
  const top = st.discardTop;
  const direction = st.direction;
  const counts = st.hands.map((h) => (Array.isArray(h) ? (h as C7Card[]).length : (h as number)));

  return (
    <div className="min-h-screen c7c-stage">
      <header className="sticky top-0 z-30 flex items-center gap-2 px-3 py-2 bg-black/40 backdrop-blur-md border-b border-white/10">
        <button onClick={() => navigate("/dtx")} aria-label="Back" className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10">
          <ArrowLeft className="w-4 h-4 text-white" />
        </button>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] tracking-[3px] text-white/50">C7 CARDS · {direction === 1 ? "→" : "←"}</div>
          <div className="text-sm font-black text-white truncate" style={{ fontFamily: "Syne, sans-serif" }}>
            {isYourTurn ? "YOUR TURN" : `Bot ${st.turn} thinking…`}
          </div>
        </div>
        <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-white/10 border border-yellow-400/30">
          <Coins className="w-3 h-3 text-yellow-400" />
          <span className="font-mono font-bold text-xs text-yellow-400">${balance.toFixed(2)}</span>
        </div>
      </header>

      <main className="relative max-w-md mx-auto" style={{ height: "calc(100vh - 184px)", minHeight: 520 }}>
        <div className="c7c-felt absolute inset-3 rounded-[28px]" />

        {/* Seats */}
        <PlayerSeat seat={2} label="Bot 2" cardCount={counts[2]} isActive={st.turn === 2} />
        <PlayerSeat seat={1} label="Bot 1" cardCount={counts[1]} isActive={st.turn === 1} />
        <PlayerSeat seat={3} label="Bot 3" cardCount={counts[3]} isActive={st.turn === 3} />
        <PlayerSeat seat={0} label="You" cardCount={counts[0]} isActive={st.turn === 0} isYou />

        {/* Center play area */}
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 pointer-events-none">
          <div className="flex items-center gap-5 pointer-events-auto">
            {/* Deck */}
            <button
              onClick={() => isYourTurn && game.draw()}
              disabled={!isYourTurn || game.loading}
              className="relative disabled:opacity-50"
              aria-label="Draw card"
            >
              <UnoCard faceDown size="lg" />
              <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-[10px] text-white/70 font-bold whitespace-nowrap">
                DECK · {st.deckSize}
              </div>
            </button>
            {/* Discard top */}
            <div className="relative">
              <UnoCard card={top} size="lg" />
              <div
                className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-[10px] font-bold whitespace-nowrap"
                style={{
                  color:
                    st.activeColor === "r" ? "#ff4d4d" :
                    st.activeColor === "b" ? "#4d8dff" :
                    st.activeColor === "g" ? "#4caf50" : "#ffd64d",
                }}
              >
                COLOR · {st.activeColor.toUpperCase()}
              </div>
            </div>
          </div>

          {st.pendingDraw > 0 && (
            <div className="pointer-events-auto px-3 py-1 mt-6 rounded-full bg-red-500/20 border border-red-500/50 text-red-300 text-xs font-bold animate-pulse">
              +{st.pendingDraw} stacked!
            </div>
          )}
        </div>
      </main>

      {/* Hand */}
      <div className="relative bg-black/40 backdrop-blur-md border-t border-white/10 pb-1">
        <div className="c7c-hand max-w-md mx-auto overflow-x-auto px-4">
          {myHand.map((card, i) => {
            const ok = isPlayable(card, top, st.activeColor, st.pendingDraw);
            return (
              <UnoCard
                key={i}
                card={card}
                playable={isYourTurn && ok}
                dimmed={isYourTurn && !ok}
                onClick={() => handleCardClick(i)}
              />
            );
          })}
        </div>
        <div className="flex gap-2 px-4 pb-2 max-w-md mx-auto">
          <button
            onClick={() => game.abandon()}
            className="flex-1 py-2 rounded-xl text-xs font-bold text-white/70"
            style={{ background: "rgba(255,77,77,0.15)", border: "1px solid rgba(255,77,77,0.4)" }}
          >
            Forfeit
          </button>
          {isYourTurn && (
            <button
              onClick={() => game.draw()}
              disabled={game.loading}
              className="flex-1 py-2 rounded-xl text-xs font-bold"
              style={{
                background: "linear-gradient(135deg, #3DD9A6, #2aa37b)",
                color: "#04100B",
              }}
            >
              {st.pendingDraw > 0 ? `Draw ${st.pendingDraw}` : "Draw"}
            </button>
          )}
        </div>
      </div>

      <UonoBottomNav />

      {/* Wild color picker */}
      {colorPicker !== null && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur">
          <div className="rounded-3xl p-5 bg-[#0a2018] border-2 border-yellow-400/40 text-center">
            <div className="text-white font-black mb-3" style={{ fontFamily: "Syne, sans-serif" }}>
              Choose a color
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(["r","b","g","y"] as const).map((c) => (
                <button
                  key={c}
                  onClick={() => pickColor(c)}
                  className="w-20 h-20 rounded-2xl font-black text-white border-2 border-white/60"
                  style={{
                    background:
                      c === "r" ? "#ff4d4d" :
                      c === "b" ? "#4d8dff" :
                      c === "g" ? "#4caf50" : "#ffd64d",
                  }}
                >
                  {c.toUpperCase()}
                </button>
              ))}
            </div>
            <button
              onClick={() => setColorPicker(null)}
              className="mt-3 text-xs text-white/60 underline"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <WinModal
        open={game.settled}
        won={st.winner === 0}
        bet={Number(myHand && game.payout !== null ? (game.payout > 0 ? game.payout / 3.5 : (st as any).__bet ?? 0) : 0) || (game.payout ?? 0) / 3.5 || 0}
        payout={game.payout ?? 0}
        serverSeed={game.serverSeed}
        onClose={() => game.reset()}
        onPlayAgain={() => { const b = (game.payout ?? 0) > 0 ? (game.payout ?? 0) / 3.5 : 5; game.reset(); setTimeout(() => game.start(b || 5), 100); }}
      />
    </div>
  );
}
