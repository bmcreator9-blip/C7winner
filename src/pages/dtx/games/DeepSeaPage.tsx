import FishingBase from "@/games/shared/FishingBase";
export default function DeepSeaPage() {
  return <FishingBase theme={{
    name: "Deep Sea", icon: "🦈", themeId: "deep-sea",
    accent: "#1e40af", accent2: "#3b82f6",
    bg: "linear-gradient(180deg, #050b2a 0%, #0c1a4d 60%, #02061a 100%)",
  }} />;
}
