import { ReactNode } from "react";
import UonoBottomNav from "@/components/casino/UonoBottomNav";

interface Props {
  children: ReactNode;
  /** Hide the bottom nav (e.g. inside an in-game flow). */
  noBottomNav?: boolean;
}

/**
 * Standard page wrapper for all 5 main tabs.
 * Owns the canvas gradient, max-width container, safe-area padding,
 * and the bottom-nav spacer so each page doesn't reinvent it.
 */
export default function PageShell({ children, noBottomNav }: Props) {
  return (
    <div
      className="min-h-screen w-full text-dtx-text"
      style={{
        background:
          "radial-gradient(ellipse 90% 50% at 50% -10%, hsl(var(--dtx-mint) / 0.10) 0%, transparent 60%), var(--dtx-gradient-hero)",
      }}
    >
      <div
        className="mx-auto w-full max-w-[460px]"
        style={{ paddingBottom: noBottomNav ? 0 : "calc(72px + env(safe-area-inset-bottom, 0px))" }}
      >
        {children}
      </div>
      {!noBottomNav && <UonoBottomNav />}
    </div>
  );
}
