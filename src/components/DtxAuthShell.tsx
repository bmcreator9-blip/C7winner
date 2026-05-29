import { ReactNode } from "react";
import AuthGuard from "./AuthGuard";
import UonoBottomNav from "@/components/casino/UonoBottomNav";

/**
 * Standard shell for authenticated user pages.
 * Provides:
 *   • AuthGuard (session enforcement)
 *   • Unified background using the active uono theme tokens
 *   • Persistent bottom nav (rule: nav visible on every /dtx/* page)
 *   • Bottom padding so content never hides behind the nav
 *
 * Pages that own a full-bleed layout (lobby, game engines) mount their own
 * nav and SHOULD NOT be wrapped with this shell.
 */
export default function DtxAuthShell({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <div
        className="min-h-screen"
        style={{
          background: "transparent",
          color: "var(--uono-text)",
          fontFamily: "var(--uono-font)",
        }}
      >
        <div className="relative mx-auto" style={{ maxWidth: 430, paddingBottom: 84, zIndex: 1 }}>
          {children}
        </div>
        <UonoBottomNav />
      </div>
    </AuthGuard>
  );
}
