import GamePageBackground from "@/components/games/primitives/GamePageBackground";
import GameHeader from "@/components/games/primitives/GameHeader";
import GameHistoryFeed from "@/components/games/primitives/GameHistoryFeed";
import ThemedSlot from "@/components/casino/ThemedSlot";

export default function BookOfDeadPage() {
  return (
    <GamePageBackground>
      <GameHeader title="Book of Dead" icon="📖" />
      <main className="px-3 pt-3 pb-24">
        <ThemedSlot theme={{
          title: "Book of Dead",
          icon: "📖",
          symbols: ["📖", "⚡", "👁", "🦅", "🏺", "💎"],
          bgGradient: "linear-gradient(135deg,#1a0800,#2d1500)",
          accentColor: "#ff8800",
          maxWin: "5,000x",
          tagline: "Rich Wilde · Egyptian Adventure",
        }} />
        <GameHistoryFeed gameType="slots" />
      </main>
    </GamePageBackground>
  );
}
