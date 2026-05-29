import { Suspense, lazy } from "react";
import { Loader2 } from "lucide-react";
import GamePageBackground from "@/components/games/primitives/GamePageBackground";
import GameHeader from "@/components/games/primitives/GameHeader";
import GameHistoryFeed from "@/components/games/primitives/GameHistoryFeed";

const MinesGame = lazy(() => import("@/components/casino/MinesGame"));

export default function MinesPage() {
  return (
    <GamePageBackground>
      <GameHeader title="Mines" icon="💣" />
      <main className="px-3 pt-3 pb-24">
        <Suspense fallback={<div className="flex items-center justify-center py-24"><Loader2 className="h-6 w-6 animate-spin" style={{ color: "var(--uono-accent)" }} /></div>}>
          <MinesGame />
        </Suspense>
        <GameHistoryFeed gameType="mines" />
      </main>
    </GamePageBackground>
  );
}
