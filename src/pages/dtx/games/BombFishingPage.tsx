import FishingBase from "@/games/shared/FishingBase";
export default function BombFishingPage() {
  return <FishingBase theme={{
    name: "Bomb Fishing", icon: "💣", themeId: "bomb",
    accent: "#dc2626", accent2: "#fb923c",
    bg: "linear-gradient(180deg, #2a0808 0%, #4d1313 60%, #1a0303 100%)",
  }} />;
}
