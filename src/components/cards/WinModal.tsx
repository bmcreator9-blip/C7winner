import { Trophy, X } from "lucide-react";

interface Props {
  open: boolean;
  won: boolean;
  bet: number;
  payout: number;
  serverSeed?: string | null;
  onClose: () => void;
  onPlayAgain: () => void;
}

export default function WinModal({ open, won, bet, payout, serverSeed, onClose, onPlayAgain }: Props) {
  if (!open) return null;

  // Render a burst of confetti when the player wins
  const confetti = won
    ? Array.from({ length: 36 }).map((_, i) => ({
        left: `${(i * 7) % 100}%`,
        dx: `${(Math.random() * 200 - 100).toFixed(0)}px`,
        delay: `${(Math.random() * 0.4).toFixed(2)}s`,
        bg: ["#FFCC00", "#3DD9A6", "#ff4d4d", "#4d8dff"][i % 4],
      }))
    : [];

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-sm">
      {won && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {confetti.map((p, i) => (
            <span
              key={i}
              className="c7c-confetti-piece"
              style={{
                left: p.left,
                top: -20,
                background: p.bg,
                ["--dx" as any]: p.dx,
                animationDelay: p.delay,
              }}
            />
          ))}
        </div>
      )}

      <div
        className="relative w-[88%] max-w-sm rounded-3xl p-6 text-center"
        style={{
          background: "linear-gradient(180deg, #0a2018 0%, #04100B 100%)",
          border: "2px solid " + (won ? "#FFCC00" : "rgba(255,255,255,0.18)"),
          boxShadow: won
            ? "0 0 40px rgba(255,204,0,0.5), 0 30px 60px rgba(0,0,0,0.7)"
            : "0 30px 60px rgba(0,0,0,0.7)",
        }}
      >
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-3 right-3 text-white/60 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full"
          style={{
            background: won ? "linear-gradient(135deg,#FFCC00,#ff8d2a)" : "rgba(255,255,255,0.06)",
          }}
        >
          {won ? <Trophy className="w-8 h-8 text-black" /> : <X className="w-8 h-8 text-white/70" />}
        </div>

        <h2 className="text-2xl font-black" style={{ fontFamily: "Syne, sans-serif", color: won ? "#FFCC00" : "white" }}>
          {won ? "YOU WIN!" : "YOU LOST"}
        </h2>

        <div className="mt-3 text-white/70 text-sm">
          Bet <span className="font-mono text-white">${bet.toFixed(2)}</span>
          {" → "}
          Payout <span className="font-mono font-bold" style={{ color: won ? "#3DD9A6" : "#ff4d4d" }}>
            ${payout.toFixed(2)}
          </span>
        </div>

        {serverSeed && (
          <details className="mt-4 text-left text-[10px] text-white/50">
            <summary className="cursor-pointer text-white/70 text-xs uppercase tracking-wider">Provably fair</summary>
            <div className="mt-1 font-mono break-all">{serverSeed}</div>
          </details>
        )}

        <div className="mt-5 flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-3 rounded-xl font-bold text-white/80"
            style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)" }}
          >
            Close
          </button>
          <button
            onClick={onPlayAgain}
            className="flex-1 py-3 rounded-xl font-black"
            style={{
              background: "linear-gradient(135deg, #3DD9A6, #2aa37b)",
              color: "#04100B",
              boxShadow: "0 6px 18px rgba(61,217,166,0.4)",
            }}
          >
            Play Again
          </button>
        </div>
      </div>
    </div>
  );
}
