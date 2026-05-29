import { useNavigate } from "react-router-dom";
import { Wallet, ArrowLeft } from "lucide-react";

interface Props {
  have?: number;
  need?: number;
  onBack?: () => void;
}

export default function InsufficientBalancePrompt({ have = 0, need, onBack }: Props) {
  const navigate = useNavigate();
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center px-6 text-center">
      <div
        className="grid h-20 w-20 place-items-center rounded-3xl mb-5"
        style={{
          background: "radial-gradient(circle at 30% 30%, #ff8d2a66, transparent 70%)",
          border: "1px solid #ff8d2a55",
          boxShadow: "0 0 40px #ff8d2a33",
        }}
      >
        <span className="text-4xl">💰</span>
      </div>

      <h2 className="text-xl font-black text-white mb-1" style={{ fontFamily: "var(--font-display, Syne, sans-serif)" }}>
        Insufficient Balance
      </h2>
      <p className="text-sm text-white/60 mb-1">Add funds to start playing</p>
      {(have > 0 || need) && (
        <p className="font-mono text-xs text-white/40 mb-5">
          Have: <span className="text-white/70">${have.toFixed(2)}</span>
          {need !== undefined && <> · Need: <span className="text-[#ffcc00]">${need.toFixed(2)}</span></>}
        </p>
      )}

      <button
        onClick={() => navigate("/dtx/deposit")}
        className="rounded-full px-6 py-3 text-sm font-black transition-transform active:scale-[0.97]"
        style={{
          background: "linear-gradient(135deg,#ff8d2a,#ffcc00)",
          color: "#0a0a0a",
          boxShadow: "0 0 24px #ff8d2a55",
        }}
      >
        <span className="inline-flex items-center gap-1.5">
          <Wallet className="h-4 w-4" /> + Add Funds
        </span>
      </button>

      <button
        onClick={() => (onBack ? onBack() : navigate(-1))}
        className="mt-3 inline-flex items-center gap-1 text-[13px] text-white/50 hover:text-white transition-colors"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Games
      </button>
    </div>
  );
}
