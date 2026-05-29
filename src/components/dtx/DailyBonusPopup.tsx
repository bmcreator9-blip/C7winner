import type { DailyBonusResult } from "@/hooks/useBonusEngine";

interface Props {
  result: DailyBonusResult;
  onClose: () => void;
}

export default function DailyBonusPopup({ result, onClose }: Props) {
  if (!result.success) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, zIndex: 9999,
        background: "rgba(0,0,0,0.7)", backdropFilter: "blur(6px)",
        display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 340, width: "100%",
          background: "linear-gradient(160deg, #1a0b3d 0%, #2a0a4d 100%)",
          border: "1.5px solid #ffb800aa",
          borderRadius: 22, padding: 28, textAlign: "center", position: "relative",
          boxShadow: "0 20px 60px rgba(255,184,0,0.35)",
        }}
      >
        <div style={{ fontSize: 56, lineHeight: 1, filter: "drop-shadow(0 0 16px #ffb800)" }}>🌟</div>
        <div style={{
          fontSize: 13, fontWeight: 900, color: "#ffb800",
          letterSpacing: 3, marginTop: 8,
        }}>DAILY BONUS</div>
        <div style={{
          fontSize: 36, fontWeight: 900, color: "#fff",
          fontFamily: "'Space Mono',monospace", marginTop: 6,
          textShadow: "0 0 16px #ffb80088",
        }}>
          +${Number(result.amount ?? 0).toFixed(2)}
        </div>
        <div style={{ fontSize: 12, color: "rgba(255,255,255,0.7)", marginTop: 4 }}>
          Day {result.streak ?? 1} streak · USDT credited
        </div>
        <button
          onClick={onClose}
          style={{
            marginTop: 20, width: "100%",
            background: "linear-gradient(135deg, #ffcc00, #ff8800)",
            border: "none", borderRadius: 12, padding: "12px 18px",
            fontWeight: 900, letterSpacing: 1.5, color: "#1a0500",
            cursor: "pointer", boxShadow: "0 6px 18px #ffcc0066",
          }}
        >
          CLAIM ✓
        </button>
      </div>
    </div>
  );
}
