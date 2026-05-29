/**
 * Game chunk prefetcher.
 *
 * The /dtx/game/:gameId route is a 3-hop waterfall on first tap:
 *   route chunk → page wrapper chunk → engine chunk
 * On a slow mobile network that easily costs 3–5s of "dead tap".
 *
 * Calling prefetchGame(id) from `onPointerDown` (fires ~150–300ms before
 * `click` on touch devices) starts both downloads early so they're warm
 * by the time React Router mounts the route.
 *
 * Safe to call repeatedly — dynamic import() is cached by the browser/Vite.
 */

type Loader = () => Promise<unknown>;

// Page wrappers (kept in sync with src/pages/dtx/DtxGamePage.tsx PAGES map).
const PAGE_LOADERS: Record<string, Loader> = {
  aviator: () => import("@/pages/dtx/games/AviatorPage"),
  "aviator-2": () => import("@/pages/dtx/games/Aviator2Page"),
  jetx: () => import("@/pages/dtx/games/JetXPage"),
  aviatrix: () => import("@/pages/dtx/games/AviatrixPage"),
  canado: () => import("@/pages/dtx/games/CanadoPage"),
  zeppelin: () => import("@/pages/dtx/games/ZeppelinPage"),
  crash: () => import("@/pages/dtx/games/CrashPage"),
  "cricket-x": () => import("@/pages/dtx/games/CricketXPage"),
  mines: () => import("@/pages/dtx/games/MinesPage"),
  dice: () => import("@/pages/dtx/games/DicePage"),
  plinko: () => import("@/pages/dtx/games/PlinkoPage"),
  limbo: () => import("@/pages/dtx/games/LimboPage"),
  hilo: () => import("@/pages/dtx/games/HiloPage"),
  wheel: () => import("@/pages/dtx/games/WheelPage"),
  keno: () => import("@/pages/dtx/games/KenoPage"),
  coinflip: () => import("@/pages/dtx/games/CoinflipPage"),
  "gates-olympus": () => import("@/pages/dtx/games/GatesOlympusPage"),
  "sweet-bonanza": () => import("@/pages/dtx/games/SweetBonanzaPage"),
  "fruit-party": () => import("@/pages/dtx/games/FruitPartyPage"),
  "big-bass": () => import("@/pages/dtx/games/BigBassPage"),
  starlight: () => import("@/pages/dtx/games/StarlightPage"),
  "wolf-gold": () => import("@/pages/dtx/games/WolfGoldPage"),
  "wild-ape": () => import("@/pages/dtx/games/WildApePage"),
  "book-of-dead": () => import("@/pages/dtx/games/BookOfDeadPage"),
  starburst: () => import("@/pages/dtx/games/StarburstPage"),
  "buffalo-king": () => import("@/pages/dtx/games/BuffaloKingPage"),
  blackjack: () => import("@/pages/dtx/games/BlackjackPage"),
  baccarat: () => import("@/pages/dtx/games/BaccaratPage"),
  "teen-patti": () => import("@/pages/dtx/games/TeenPattiPage"),
  rummy: () => import("@/pages/dtx/games/RummyPage"),
  "dragon-tiger": () => import("@/pages/dtx/games/DragonTigerPage"),
  "andar-bahar": () => import("@/pages/dtx/games/AndarBaharPage"),
  ludo: () => import("@/pages/dtx/games/LudoPage"),
  "happy-fishing": () => import("@/pages/dtx/games/HappyFishingPage"),
  "ocean-king": () => import("@/pages/dtx/games/OceanKingPage"),
  "fish-hunter": () => import("@/pages/dtx/games/FishHunterPage"),
  "deep-sea": () => import("@/pages/dtx/games/DeepSeaPage"),
  "bomb-fishing": () => import("@/pages/dtx/games/BombFishingPage"),
  "dragon-king": () => import("@/pages/dtx/games/DragonKingPage"),
};

// Engine chunks — kick these off in parallel with the page so the second
// waterfall hop overlaps the first. We don't know exactly which engine each
// page uses, but a coarse family hint covers the common cases.
const ENGINE_LOADERS: Record<string, Loader> = {
  crash: () => import("@/games/shared/CrashBase"),
  fishing: () => import("@/games/shared/FishingBase"),
  mines: () => import("@/components/casino/MinesGame"),
  dice: () => import("@/components/casino/DiceGame"),
  plinko: () => import("@/components/casino/PlinkoGame"),
  limbo: () => import("@/components/casino/LimboGame"),
  hilo: () => import("@/components/casino/HiloGame"),
  wheel: () => import("@/components/casino/WheelGame"),
  keno: () => import("@/components/casino/KenoGame"),
  coinflip: () => import("@/components/casino/CoinflipGame"),
  slots: () => import("@/components/casino/SlotsGame"),
  themedSlot: () => import("@/components/casino/ThemedSlot"),
  wildApe: () => import("@/components/casino/WildApeSlot"),
  cards: () => import("@/games/shared/CardGames"),
};

const CRASH_IDS = new Set([
  "aviator", "aviator-2", "jetx", "aviatrix", "canado", "zeppelin", "crash", "cricket-x",
]);
const FISHING_IDS = new Set([
  "happy-fishing", "ocean-king", "fish-hunter", "deep-sea", "bomb-fishing", "dragon-king",
]);
const SLOTS_IDS = new Set(["fruit-party", "big-bass", "starlight", "wolf-gold"]);
const THEMED_SLOT_IDS = new Set([
  "gates-olympus", "sweet-bonanza", "book-of-dead", "starburst", "buffalo-king",
]);
const CARD_IDS = new Set(["teen-patti", "rummy", "blackjack", "baccarat", "dragon-tiger", "andar-bahar"]);

function engineKey(gameId: string): string | null {
  if (CRASH_IDS.has(gameId)) return "crash";
  if (FISHING_IDS.has(gameId)) return "fishing";
  if (SLOTS_IDS.has(gameId)) return "slots";
  if (THEMED_SLOT_IDS.has(gameId)) return "themedSlot";
  if (CARD_IDS.has(gameId)) return "cards";
  if (gameId === "wild-ape") return "wildApe";
  if (ENGINE_LOADERS[gameId]) return gameId;
  return null;
}

const started = new Set<string>();

export function prefetchGame(gameId: string | undefined | null): void {
  if (!gameId || started.has(gameId)) return;
  started.add(gameId);
  // Fire both downloads in parallel; ignore failures (route will retry on mount).
  PAGE_LOADERS[gameId]?.().catch(() => {});
  const ek = engineKey(gameId);
  if (ek) ENGINE_LOADERS[ek]?.().catch(() => {});
}
