import GamePageBackground from "@/components/games/primitives/GamePageBackground";
import GameHeader from "@/components/games/primitives/GameHeader";
import GameHistoryFeed from "@/components/games/primitives/GameHistoryFeed";
import ThemedSlot from "@/components/casino/ThemedSlot";

export default function BuffaloKingPage() {
  return (
    <GamePageBackground>
      <GameHeader title="Buffalo King" icon="🦬" />
      <main className="px-3 pt-3 pb-24">
        <ThemedSlot theme={{
          title: "Buffalo King",
          icon: "🦬",
          symbols: ["🦬", "🦅", "🐺", "🌵", "💎", "⭐"],
          bgGradient: "linear-gradient(135deg,#1a0f00,#2d1a00)",
          accentColor: "#ff6600",
          maxWin: "93,750x",
          tagline: "Wild Plains · Megaways",
        }} />
        <GameHistoryFeed gameType="slots" />
      </main>
    </GamePageBackground>
  );
}
