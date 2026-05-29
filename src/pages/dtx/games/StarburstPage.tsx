import GamePageBackground from "@/components/games/primitives/GamePageBackground";
import GameHeader from "@/components/games/primitives/GameHeader";
import GameHistoryFeed from "@/components/games/primitives/GameHistoryFeed";
import ThemedSlot from "@/components/casino/ThemedSlot";

export default function StarburstPage() {
  return (
    <GamePageBackground>
      <GameHeader title="Starburst" icon="💫" />
      <main className="px-3 pt-3 pb-24">
        <ThemedSlot theme={{
          title: "Starburst",
          icon: "💫",
          symbols: ["💫", "⭐", "🌟", "💎", "🔮", "🪩"],
          bgGradient: "linear-gradient(135deg,#000833,#001a4d)",
          accentColor: "#00aaff",
          maxWin: "500x",
          tagline: "Cosmic Gems · Expanding Wilds",
        }} />
        <GameHistoryFeed gameType="slots" />
      </main>
    </GamePageBackground>
  );
}
