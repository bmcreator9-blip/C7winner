import CardBase, { type CardTheme } from "@/games/shared/CardBase";

// Each card game: unique accent + felt + side options
export const THEMES: Record<string, CardTheme> = {
  teen_patti: {
    name: "Teen Patti",
    icon: "🎴",
    accent: "#ff3399",
    accent2: "#ff66b3",
    felt: "linear-gradient(180deg, #1a0a14 0%, #2a0a1e 50%, #1a0a14 100%)",
    layout: "vs",
  },
  rummy: {
    name: "Rummy",
    icon: "🃏",
    accent: "#1fb97f",
    accent2: "#a677ff",
    felt: "linear-gradient(180deg, #0f0a1f 0%, #0B1F17 50%, #0f0a1f 100%)",
    layout: "vs",
  },
  blackjack: {
    name: "Blackjack",
    icon: "♠️",
    accent: "#3dd9a6",
    accent2: "#33ffaa",
    felt: "linear-gradient(180deg, #0a1a0d 0%, #0d2618 50%, #0a1a0d 100%)",
    layout: "vs",
  },
  baccarat: {
    name: "Baccarat",
    icon: "💎",
    accent: "#ffcc00",
    accent2: "#ffe066",
    felt: "linear-gradient(180deg, #1a1408 0%, #2a1f0a 50%, #1a1408 100%)",
    layout: "vs",
    sides: [
      { value: "player", label: "Player", mult: "2x" },
      { value: "banker", label: "Banker", mult: "1.95x" },
      { value: "tie", label: "Tie", mult: "9x" },
    ],
    defaultSide: "player",
  },
  dragon_tiger: {
    name: "Dragon Tiger",
    icon: "🐉",
    accent: "#ff4444",
    accent2: "#ff8800",
    felt: "linear-gradient(180deg, #1a0808 0%, #2a0d0d 50%, #1a0808 100%)",
    layout: "split",
    sides: [
      { value: "dragon", label: "Dragon", mult: "1.95x" },
      { value: "tiger", label: "Tiger", mult: "1.95x" },
      { value: "tie", label: "Tie", mult: "8x" },
    ],
    defaultSide: "dragon",
  },
  andar_bahar: {
    name: "Andar Bahar",
    icon: "🪔",
    accent: "#ff6600",
    accent2: "#ffaa00",
    felt: "linear-gradient(180deg, #1a0f08 0%, #2a1808 50%, #1a0f08 100%)",
    layout: "joker",
    sides: [
      { value: "andar", label: "Andar", mult: "1.9x" },
      { value: "bahar", label: "Bahar", mult: "2.0x" },
    ],
    defaultSide: "andar",
  },
};

export const TeenPattiGame = () => <CardBase gameType="teen_patti" theme={THEMES.teen_patti} />;
export const RummyGame = () => <CardBase gameType="rummy" theme={THEMES.rummy} />;
export const BlackjackCardGame = () => <CardBase gameType="blackjack" theme={THEMES.blackjack} />;
export const BaccaratCardGame = () => <CardBase gameType="baccarat" theme={THEMES.baccarat} />;
export const DragonTigerGame = () => <CardBase gameType="dragon_tiger" theme={THEMES.dragon_tiger} />;
export const AndarBaharGame = () => <CardBase gameType="andar_bahar" theme={THEMES.andar_bahar} />;
