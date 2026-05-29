import { useNavigate } from "react-router-dom";
import { useDtxStore } from "@/store/dtxStore";
import UonoThemeSwitcher from "@/components/casino/UonoThemeSwitcher";
import { tap } from "@/lib/tap";
import { useDtxBalance } from "@/hooks/useDtxBalance";

/**
 * Phase 6 — Immersive Lobby Header
 * Glass + parallax brand mark, shimmering balance pill, neon CTAs.
 * Drop-in replacement for the old sticky header in UONOStyle.
 * Preserves every action target the previous header exposed.
 */
export default function ImmersiveHeader() {
  const navigate = useNavigate();
  useDtxBalance();
  const balance = useDtxStore((s) => s.balance);

  const fmtBalance = balance.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return (
    <div
      className="imm-glass-dark safe-top"
      style={{
        position: "sticky",
        top: 0,
        zIndex: 100,
        padding: "10px 14px",
        display: "flex",
        alignItems: "center",
        gap: 10,
        borderBottom: "1px solid rgba(255,204,0,0.12)",
      }}
    >
      {/* Soft brand glow behind the row */}
      <span
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          background:
            "radial-gradient(60% 120% at 0% 50%, rgba(255,204,0,0.10), transparent 60%), radial-gradient(60% 120% at 100% 50%, rgba(255,43,214,0.10), transparent 60%)",
        }}
      />

      {/* Logo + brand */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0, position: "relative" }}>
        <button
          onClick={() => { tap.light(); navigate("/dtx/settings"); }}
          aria-label="Profile"
          style={{
            width: 38, height: 38, borderRadius: "50%",
            background: "linear-gradient(135deg, #ff2bd6, #7b2bff)",
            border: "2px solid #ffcc00",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 18, color: "#fff", cursor: "pointer",
            boxShadow: "0 0 16px rgba(255,43,214,0.45), inset 0 0 8px rgba(255,255,255,0.15)",
            padding: 0,
          }}
        >
          😎
        </button>
        <span
          style={{
            fontFamily: "'Syne','Inter',sans-serif",
            fontWeight: 900,
            fontSize: 22,
            letterSpacing: 2,
            background: "linear-gradient(135deg, #3dd9a6, #ffcc00)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
            backgroundClip: "text",
            lineHeight: 1,
          }}
        >
          DREAMX
        </span>
      </div>

      {/* Balance pill — shimmering glass with deposit "+" */}
      <button
        onClick={() => { tap.light(); navigate("/dtx/wallet"); }}
        className="imm-glass shimmer btn-press"
        style={{
          flex: 1,
          minWidth: 0,
          position: "relative",
          borderRadius: 22,
          padding: "7px 10px 7px 12px",
          display: "flex",
          alignItems: "center",
          gap: 8,
          cursor: "pointer",
          color: "#fff",
          border: "1.5px solid rgba(255,204,0,0.55)",
          boxShadow:
            "0 0 14px rgba(255,204,0,0.22), inset 0 1px 0 rgba(255,255,255,0.06)",
          fontFamily: "inherit",
        }}
      >
        <span style={{ fontSize: 16 }}>🪙</span>
        <span
          style={{
            fontSize: 15,
            fontWeight: 900,
            color: "#ffcc00",
            fontFamily: "'Space Mono',monospace",
            textShadow: "0 0 8px rgba(255,204,0,0.45)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          ${fmtBalance}
        </span>
        <span
          aria-hidden
          onClick={(e) => { e.stopPropagation(); tap.light(); navigate("/dtx/deposit"); }}
          style={{
            marginLeft: "auto",
            background: "linear-gradient(135deg, #ffcc00, #ff8800)",
            borderRadius: "50%",
            width: 22, height: 22,
            color: "#1a0500",
            fontSize: 15,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontWeight: 900,
            boxShadow: "0 0 10px rgba(255,204,0,0.7)",
          }}
        >
          +
        </span>
      </button>

      {/* Withdraw */}
      <button
        onClick={(e) => { e.stopPropagation(); tap.light(); navigate("/dtx/withdraw"); }}
        aria-label="Withdraw"
        title="Withdraw"
        className="btn-press"
        style={{
          background: "linear-gradient(135deg, rgba(255,43,214,0.18), rgba(123,43,255,0.18))",
          border: "1.5px solid rgba(255,43,214,0.55)",
          borderRadius: "50%",
          width: 34, height: 34,
          display: "flex", alignItems: "center", justifyContent: "center",
          cursor: "pointer",
          color: "#ff2bd6",
          fontSize: 16, fontWeight: 900,
          boxShadow: "0 0 10px rgba(255,43,214,0.45)",
          flexShrink: 0,
        }}
      >
        ↑
      </button>

      <UonoThemeSwitcher compact />

      {/* Promos */}
      <button
        onClick={() => { tap.light(); navigate("/dtx/promotions"); }}
        aria-label="Promotions"
        className="btn-press"
        style={{
          background: "none", border: "none", padding: 0,
          fontSize: 22, cursor: "pointer",
        }}
      >
        🎁
      </button>

      {/* Settings */}
      <button
        onClick={() => { tap.light(); navigate("/dtx/settings"); }}
        aria-label="Settings"
        className="btn-press"
        style={{ background: "none", border: "none", padding: 0, fontSize: 22, cursor: "pointer", color: "#fff" }}
      >
        ⚙️
      </button>
    </div>
  );
}
