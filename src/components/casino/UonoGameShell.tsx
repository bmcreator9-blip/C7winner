import { ReactNode, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useDtxStore } from "@/store/dtxStore";
import { useDtxBalance } from "@/hooks/useDtxBalance";
import DtxFundModal from "@/components/dtx/DtxFundModal";
import UonoThemeSwitcher from "@/components/casino/UonoThemeSwitcher";
import UonoBottomNav from "@/components/casino/UonoBottomNav";

interface Props {
  title: string;
  icon?: string;
  children: ReactNode;
}

export default function UonoGameShell({ title, icon = "🎮", children }: Props) {
  const navigate = useNavigate();
  useDtxBalance();
  const balance = useDtxStore((s) => s.balance);
  const [depositOpen, setDepositOpen] = useState(false);

  return (
    <div
      className="min-h-screen"
      style={{
        background:
          "linear-gradient(180deg, var(--uono-bg) 0%, var(--uono-bg-2) 50%, var(--uono-bg) 100%)",
        color: "var(--uono-text)",
        fontFamily: "var(--uono-font)",
      }}
    >
      <div
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 20%, var(--uono-accent-soft) 0%, transparent 50%), radial-gradient(circle at 80% 80%, var(--uono-accent-soft) 0%, transparent 50%)",
        }}
      />

      <div className="relative z-10 mx-auto" style={{ maxWidth: 430 }}>
        {/* Header */}
        <div
          className="sticky top-0 z-30 flex items-center gap-2 px-3 py-2.5 backdrop-blur-md"
          style={{
            background: "color-mix(in srgb, var(--uono-bg) 80%, transparent)",
            borderBottom: "1px solid var(--uono-border)",
          }}
        >
          <button
            onClick={() => navigate("/dtx")}
            className="flex h-9 w-9 items-center justify-center rounded-full"
            style={{ background: "var(--uono-surface)", border: "1px solid var(--uono-border)" }}
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" style={{ color: "var(--uono-accent)" }} />
          </button>

          <div className="flex items-center gap-2 flex-1 min-w-0">
            <span className="text-xl" style={{ filter: "drop-shadow(0 0 6px var(--uono-accent))" }}>
              {icon}
            </span>
            <div className="min-w-0">
              <div className="text-[9px] tracking-[3px]" style={{ color: "var(--uono-text-dim)" }}>
                LIVE GAME
              </div>
              <div className="text-sm font-extrabold truncate" style={{ color: "var(--uono-text)", letterSpacing: 1 }}>
                {title.toUpperCase()}
              </div>
            </div>
          </div>

          <UonoThemeSwitcher compact />

          <button
            onClick={() => navigate("/dtx/wallet")}
            className="flex items-center gap-1.5 rounded-full px-3 py-1.5"
            style={{ background: "var(--uono-surface)", border: "1px solid var(--uono-accent-2)" }}
          >
            <span style={{ fontSize: 14 }}>🪙</span>
            <span
              className="font-extrabold tabular-nums"
              style={{ fontSize: 13, color: "var(--uono-accent-2)", fontFamily: "monospace" }}
            >
              {balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span
              className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full font-extrabold"
              style={{
                background: "var(--uono-accent)",
                color: "var(--uono-cta-text)",
                fontSize: 13,
              }}
            >
              +
            </span>
          </button>
          <button
            onClick={() => navigate("/dtx/withdraw")}
            aria-label="Withdraw"
            title="Withdraw"
            className="flex h-8 w-8 items-center justify-center rounded-full font-extrabold"
            style={{ background: "var(--uono-surface)", border: "1px solid var(--uono-border)", color: "var(--uono-accent)", fontSize: 14 }}
          >
            ↑
          </button>
        </div>

        <main className="uono-game-interior px-3 pt-3 pb-24">{children}</main>

        <UonoBottomNav />
      </div>

      <DtxFundModal open={depositOpen} onClose={() => setDepositOpen(false)} />
    </div>
  );
}
