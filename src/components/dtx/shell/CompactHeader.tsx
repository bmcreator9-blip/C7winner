import { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Coins } from "lucide-react";

interface Props {
  title: string;
  subtitle?: string;
  backTo?: string | null;
  balance?: number | null;
  right?: ReactNode;
}

/**
 * Sticky 56px header used on Games / Bonus / Profile.
 * Always shows the balance pill on the right unless overridden.
 */
export default function CompactHeader({ title, subtitle, backTo, balance, right }: Props) {
  const navigate = useNavigate();

  return (
    <header
      className="sticky top-0 z-30 flex items-center gap-2 px-3 py-2.5 border-b"
      style={{
        background: "hsl(var(--dtx-bg) / 0.85)",
        borderColor: "hsl(var(--dtx-border) / 0.25)",
        backdropFilter: "blur(14px)",
        WebkitBackdropFilter: "blur(14px)",
        paddingTop: "calc(10px + env(safe-area-inset-top, 0px))",
      }}
    >
      {backTo !== null && (
        <button
          onClick={() => (backTo ? navigate(backTo) : navigate(-1))}
          aria-label="Back"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/10 transition"
        >
          <ArrowLeft className="h-4 w-4 text-dtx-muted" />
        </button>
      )}
      <div className="flex-1 min-w-0">
        <h1
          className="text-base font-black truncate leading-tight"
          style={{ fontFamily: "Syne, sans-serif", letterSpacing: 0.3 }}
        >
          {title}
        </h1>
        {subtitle && (
          <p className="text-[11px] text-dtx-muted truncate leading-tight mt-0.5">{subtitle}</p>
        )}
      </div>
      {right ?? (
        balance !== undefined && balance !== null && (
          <div
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full"
            style={{
              background: "hsl(var(--dtx-mint) / 0.08)",
              border: "1px solid hsl(var(--dtx-mint) / 0.35)",
            }}
          >
            <Coins className="h-3.5 w-3.5" style={{ color: "hsl(var(--dtx-gold))" }} />
            <span
              className="text-sm font-black tabular-nums"
              style={{ fontFamily: "Space Mono, monospace", color: "hsl(var(--dtx-gold))" }}
            >
              ${(balance ?? 0).toFixed(2)}
            </span>
          </div>
        )
      )}
    </header>
  );
}
