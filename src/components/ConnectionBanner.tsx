import { useConnectionStatus } from "@/hooks/useConnectionStatus";
import { WifiOff, Loader2 } from "lucide-react";

/**
 * Top-of-viewport banner shown when offline or reconnecting.
 * Pure UI — pair with `useConnectionStatus()` in game loops to pause state.
 */
export default function ConnectionBanner() {
  const state = useConnectionStatus();
  if (state === "online") return null;

  const offline = state === "offline";
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        "fixed top-0 inset-x-0 z-[100] px-3 py-2 text-xs font-semibold text-center " +
        (offline
          ? "bg-rose-600/95 text-white"
          : "bg-amber-500/95 text-amber-950")
      }
    >
      <span className="inline-flex items-center gap-2">
        {offline ? <WifiOff className="h-4 w-4" /> : <Loader2 className="h-4 w-4 animate-spin" />}
        {offline ? "You're offline — bets and live updates are paused." : "Reconnecting to live updates…"}
      </span>
    </div>
  );
}
