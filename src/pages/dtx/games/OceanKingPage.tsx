import FishingBase from "@/games/shared/FishingBase";
export default function OceanKingPage() {
  return <FishingBase theme={{
    name: "Ocean King", icon: "🌊", themeId: "ocean-king",
    accent: "#0284c7", accent2: "#22d3ee",
    bg: "linear-gradient(180deg, #001f3f 0%, #013a63 60%, #001428 100%)",
  }} />;
}
