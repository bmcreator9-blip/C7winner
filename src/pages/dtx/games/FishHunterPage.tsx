import FishingBase from "@/games/shared/FishingBase";
export default function FishHunterPage() {
  return <FishingBase theme={{
    name: "Fish Hunter", icon: "🐠", themeId: "hunter",
    accent: "#06b6d4", accent2: "#67e8f9",
    bg: "linear-gradient(180deg, #042f3a 0%, #0b5466 60%, #03212a 100%)",
  }} />;
}
