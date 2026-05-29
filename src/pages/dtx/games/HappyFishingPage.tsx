import FishingBase from "@/games/shared/FishingBase";
export default function HappyFishingPage() {
  return <FishingBase theme={{
    name: "Happy Fishing", icon: "🎣", themeId: "happy",
    accent: "#0ea5e9", accent2: "#38bdf8",
    bg: "linear-gradient(180deg, #03283d 0%, #0a4d6e 60%, #062a40 100%)",
  }} />;
}
