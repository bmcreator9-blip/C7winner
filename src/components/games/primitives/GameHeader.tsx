import { useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, Plus } from "lucide-react";
import { useDtxStore } from "@/store/dtxStore";
import { useDtxBalance } from "@/hooks/useDtxBalance";

interface Props {
  title: string;
  icon?: string;
  subtitle?: string;
}

/**
 * Premium glass header — cinematic Emerald Vault treatment. Used on every
 * game page; pairs with GamePageBackground's ambient backdrop.
 */
export default function GameHeader({ title, icon = "🎮", subtitle = "LIVE GAME" }: Props) {
  const navigate = useNavigate();
  useDtxBalance();
  const balance = useDtxStore((s) => s.balance);

  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate("/dtx");
  };

  return (
    <header
      className="sticky top-0 z-30 flex items-center gap-2 px-3 py-2.5"
      style={{
        background: "linear-gradient(180deg, rgba(7,28,20,0.92) 0%, rgba(4,16,11,0.72) 100%)",
        backdropFilter: "blur(14px) saturate(160%)",
        WebkitBackdropFilter: "blur(14px) saturate(160%)",
        borderBottom: "1px solid var(--c-hairline)",
        boxShadow: "0 8px 24px -12px rgba(0,0,0,0.6)",
      }}
    >
      <button
        onClick={goBack}
        className="flex h-9 w-9 items-center justify-center rounded-full transition-transform active:scale-90"
        style={{
          background: "rgba(61,217,166,0.08)",
          border: "1px solid var(--c-border)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06)",
        }}
        aria-label="Back to lobby"
      >
        <ArrowLeft className="h-4 w-4" style={{ color: "var(--c-mint)" }} />
      </button>

      <div className="flex items-center gap-2 flex-1 min-w-0">
        <span
          className="text-2xl"
          style={{ filter: "drop-shadow(0 0 8px rgba(61,217,166,0.55))" }}
        >
          {icon}
        </span>
        <div className="min-w-0">
          <div
            className="text-[9px] tracking-[3px] font-bold"
            style={{ color: "var(--c-mint)" }}
          >
            {subtitle}
          </div>
          <div
            className="text-sm font-extrabold truncate"
            style={{
              color: "var(--c-text)",
              letterSpacing: 1.2,
              textShadow: "0 1px 12px rgba(61,217,166,0.25)",
            }}
          >
            {title.toUpperCase()}
          </div>
        </div>
      </div>

      {/* Balance pill — glossy emerald */}
      <button
        onClick={() => navigate("/dtx/wallet")}
        className="flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-transform active:scale-95"
        style={{
          background:
            "linear-gradient(135deg, rgba(61,217,166,0.18), rgba(31,185,127,0.08))",
          border: "1px solid var(--c-hairline)",
          boxShadow:
            "inset 0 1px 0 rgba(255,255,255,0.08), 0 0 18px rgba(61,217,166,0.15)",
        }}
        aria-label="Open wallet"
      >
        <span style={{ fontSize: 14 }}>🪙</span>
        <span
          className="font-extrabold tabular-nums"
          style={{
            fontSize: 13,
            color: "var(--c-text)",
            fontFamily: "'Space Mono', monospace",
          }}
        >
          {balance.toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
        </span>
        <span
          className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full"
          style={{
            background: "linear-gradient(135deg, var(--c-mint), var(--c-mint2))",
            color: "#04100B",
            boxShadow: "0 0 10px rgba(61,217,166,0.55)",
          }}
        >
          <Plus className="h-3 w-3" strokeWidth={3} />
        </span>
      </button>

      <button
        onClick={() => navigate("/dtx/withdraw")}
        aria-label="Withdraw"
        className="flex h-8 w-8 items-center justify-center rounded-full transition-transform active:scale-90"
        style={{
          background: "rgba(255,204,0,0.08)",
          border: "1px solid rgba(255,204,0,0.28)",
          color: "var(--c-gold)",
        }}
      >
        <ArrowUpRight className="h-4 w-4" strokeWidth={2.5} />
      </button>
    </header>
  );
}
