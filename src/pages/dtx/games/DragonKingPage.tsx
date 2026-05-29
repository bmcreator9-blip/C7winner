import FishingBase from "@/games/shared/FishingBase";
export default function DragonKingPage() {
  return <FishingBase theme={{
    name: "Dragon King", icon: "🐉", themeId: "dragon-king",
    accent: "#f97316", accent2: "#facc15",
    bg: "linear-gradient(180deg, #2a1408 0%, #4d2811 60%, #1a0a04 100%)",
  }} />;
}
