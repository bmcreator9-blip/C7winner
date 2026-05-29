import GamePageBackground from "@/components/games/primitives/GamePageBackground";
import GameHeader from "@/components/games/primitives/GameHeader";
import GameHistoryFeed from "@/components/games/primitives/GameHistoryFeed";
import ThemedSlot from "@/components/casino/ThemedSlot";

export default function SweetBonanzaPage() {
  return (
    <GamePageBackground>
      <GameHeader title="Sweet Bonanza" icon="🍬" />
      <main className="px-3 pt-3 pb-24">
        <ThemedSlot theme={{
          title: "Sweet Bonanza",
          icon: "🍬",
          symbols: ["🍬", "🍭", "🍒", "🍇", "🍋", "💣"],
          bgGradient: "linear-gradient(135deg,#1a0020,#2d0035)",
          accentColor: "#ff44aa",
          maxWin: "21,100x",
          tagline: "Candy Cluster Pays",
        }} />
        <GameHistoryFeed gameType="slots" />
      </main>
    </GamePageBackground>
  );
}
