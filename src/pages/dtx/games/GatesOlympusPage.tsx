import GamePageBackground from "@/components/games/primitives/GamePageBackground";
import GameHeader from "@/components/games/primitives/GameHeader";
import GameHistoryFeed from "@/components/games/primitives/GameHistoryFeed";
import ThemedSlot from "@/components/casino/ThemedSlot";

export default function GatesOlympusPage() {
  return (
    <GamePageBackground>
      <GameHeader title="Gates of Olympus" icon="⚡" />
      <main className="px-3 pt-3 pb-24">
        <ThemedSlot theme={{
          title: "Gates of Olympus",
          icon: "⚡",
          symbols: ["⚡", "👑", "💍", "🔮", "🪄", "💜"],
          bgGradient: "linear-gradient(135deg,#1a0035,#2d0055)",
          accentColor: "#1fb97f",
          maxWin: "5,000x",
          tagline: "Zeus' Wrath · Tumble Wins",
        }} />
        <GameHistoryFeed gameType="slots" />
      </main>
    </GamePageBackground>
  );
}
