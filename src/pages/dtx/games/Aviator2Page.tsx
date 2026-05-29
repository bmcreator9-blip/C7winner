import { Suspense, lazy } from "react";
import { Loader2 } from "lucide-react";

const CrashBase = lazy(() => import("@/games/shared/CrashBase"));

/**
 * Crash-family page. CrashBase owns its own full-screen header, betting panel,
 * canvas, and bet feed — so this page renders it standalone (no shared shell).
 */
export default function Aviator2Page() {
  return (
    <Suspense fallback={<div className="flex items-center justify-center min-h-screen bg-black"><Loader2 className="h-6 w-6 animate-spin" style={{ color: "#3dd9a6" }} /></div>}>
      <CrashBase gameId="aviator-2" />
    </Suspense>
  );
}
