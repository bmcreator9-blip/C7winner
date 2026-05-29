import { useParams, Navigate } from "react-router-dom";
import { lazy, Suspense, ComponentType, LazyExoticComponent } from "react";
import { Loader2 } from "lucide-react";
import { getGame } from "@/config/games";
import ComingSoonPage from "./games/ComingSoonPage";
import LiveComingSoonPage from "./games/LiveComingSoonPage";

type LazyPage = LazyExoticComponent<ComponentType>;

/**
 * Game Router: resolves :gameId and renders that game's OWN standalone page.
 * Each page owns its layout (header + betting panel + canvas + history).
 * This router does not wrap content in a shared shell.
 */
const PAGES: Record<string, LazyPage> = {
  // Crash family — each renders CrashBase standalone
  aviator: lazy(() => import("./games/AviatorPage")),
  "aviator-2": lazy(() => import("./games/Aviator2Page")),
  jetx: lazy(() => import("./games/JetXPage")),
  aviatrix: lazy(() => import("./games/AviatrixPage")),
  canado: lazy(() => import("./games/CanadoPage")),
  zeppelin: lazy(() => import("./games/ZeppelinPage")),
  crash: lazy(() => import("./games/CrashPage")),
  "cricket-x": lazy(() => import("./games/CricketXPage")),

  // Instant games
  mines: lazy(() => import("./games/MinesPage")),
  dice: lazy(() => import("./games/DicePage")),
  plinko: lazy(() => import("./games/PlinkoPage")),
  limbo: lazy(() => import("./games/LimboPage")),
  hilo: lazy(() => import("./games/HiloPage")),
  // NOTE: `wheel` intentionally NOT in PAGES — `/dtx/wheel` is owned by
  // the static DtxWheelPage (daily spin) route registered in App.tsx.
  // The Wheel game engine is reachable at `/dtx/wheel-game`.
  "wheel-game": lazy(() => import("./games/WheelPage")),
  keno: lazy(() => import("./games/KenoPage")),
  coinflip: lazy(() => import("./games/CoinflipPage")),
  uono: lazy(() => import("./games/UonoSlotWinnerPage")),

  // Slots
  "gates-olympus": lazy(() => import("./games/GatesOlympusPage")),
  "sweet-bonanza": lazy(() => import("./games/SweetBonanzaPage")),
  "fruit-party": lazy(() => import("./games/FruitPartyPage")),
  "big-bass": lazy(() => import("./games/BigBassPage")),
  starlight: lazy(() => import("./games/StarlightPage")),
  "wolf-gold": lazy(() => import("./games/WolfGoldPage")),
  "wild-ape": lazy(() => import("./games/WildApePage")),
  "book-of-dead": lazy(() => import("./games/BookOfDeadPage")),
  starburst: lazy(() => import("./games/StarburstPage")),
  "buffalo-king": lazy(() => import("./games/BuffaloKingPage")),

  // Card games (table)
  blackjack: lazy(() => import("./games/BlackjackPage")),
  baccarat: lazy(() => import("./games/BaccaratPage")),

  // Card games
  "teen-patti": lazy(() => import("./games/TeenPattiPage")),
  rummy: lazy(() => import("./games/RummyPage")),
  "dragon-tiger": lazy(() => import("./games/DragonTigerPage")),
  "andar-bahar": lazy(() => import("./games/AndarBaharPage")),
  ludo: lazy(() => import("./games/LudoPage")),

  // Fishing — all share FishingBase engine + different themes
  "happy-fishing": lazy(() => import("./games/HappyFishingPage")),
  "ocean-king":    lazy(() => import("./games/OceanKingPage")),
  "fish-hunter":   lazy(() => import("./games/FishHunterPage")),
  "deep-sea":      lazy(() => import("./games/DeepSeaPage")),
  "bomb-fishing":  lazy(() => import("./games/BombFishingPage")),
  "dragon-king":   lazy(() => import("./games/DragonKingPage")),

};

// Slugs intentionally routed to the generic ComingSoonPage with their catalog
// name + icon (resolved via getGame). Listed here so the audit guarantees a
// known route exists for every catalog entry, instead of relying on the
// implicit fallback below.
const COMING_SOON_SLUGS = new Set<string>([
  // Indian
  "jhandi-munda", "call-break",
  // Sports
  "football", "ipl-cricket", "basketball", "tennis", "e-sports", "kabaddi",
]);

// Live dealer slugs — all route to the LiveComingSoonPage
const LIVE_SLUGS = new Set([
  "live-roulette", "crazy-time", "monopoly-live",
  "live-blackjack", "live-baccarat",
]);

export default function DtxGamePage() {
  const { gameId } = useParams<{ gameId: string }>();
  if (!gameId) return <Navigate to="/dtx" replace />;

  const game = getGame(gameId);

  if (LIVE_SLUGS.has(gameId)) {
    return <LiveComingSoonPage name={game?.name ?? gameId} icon={game?.icon ?? "🎰"} />;
  }

  if (COMING_SOON_SLUGS.has(gameId)) {
    return <ComingSoonPage name={game?.name ?? gameId} icon={game?.icon ?? "✨"} />;
  }

  const Page = PAGES[gameId];
  if (Page) {
    return (
      <Suspense fallback={<div className="flex items-center justify-center min-h-screen" style={{ background: "var(--uono-bg)" }}><Loader2 className="h-6 w-6 animate-spin" style={{ color: "var(--uono-accent)" }} /></div>}>
        <Page />
      </Suspense>
    );
  }

  return <ComingSoonPage name={game?.name ?? gameId} icon={game?.icon ?? "✨"} />;
}
