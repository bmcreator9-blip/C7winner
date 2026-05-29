export type GameSection = "spribe" | "indian" | "slots" | "live" | "sports" | "fishing";
export type GameBadge = "LIVE" | "HOT" | "NEW" | null;

export interface Game {
  id: string;
  name: string;
  icon: string;
  color: string;
  section: GameSection;
  badge: GameBadge;
  players: number;
  route: string;
}

export const GAMES: Game[] = [
  // CRASH / SPRIBE
  { id: "aviator",      name: "Aviator",      icon: "✈️", color: "#ff4444", section: "spribe", badge: "LIVE", players: 8891, route: "/dtx/aviator" },
  { id: "aviator-2",    name: "Aviator II",   icon: "🛩️", color: "#0099ff", section: "spribe", badge: "HOT",  players: 3421, route: "/dtx/aviator-2" },
  { id: "jetx",         name: "JetX",         icon: "🚀", color: "#ff6600", section: "spribe", badge: "HOT",  players: 2103, route: "/dtx/jetx" },
  { id: "aviatrix",     name: "Aviatrix",     icon: "🛸", color: "#8855ff", section: "spribe", badge: null,   players: 1204, route: "/dtx/aviatrix" },
  { id: "canado",       name: "Canado",       icon: "🎈", color: "#ff6644", section: "spribe", badge: null,   players: 567,  route: "/dtx/canado" },
  { id: "zeppelin",     name: "Zeppelin",     icon: "🚁", color: "#ffcc00", section: "spribe", badge: null,   players: 445,  route: "/dtx/zeppelin" },
  { id: "crash",        name: "Crash",        icon: "💥", color: "#ff6600", section: "spribe", badge: "HOT",  players: 2847, route: "/dtx/crash" },
  { id: "mines",        name: "Mines",        icon: "💣", color: "#ff8800", section: "spribe", badge: "HOT",  players: 1923, route: "/dtx/mines" },
  { id: "plinko",       name: "Plinko",       icon: "🎯", color: "#00ccff", section: "spribe", badge: null,   players: 876,  route: "/dtx/plinko" },
  { id: "dice",         name: "Dice",         icon: "🎲", color: "#8855ff", section: "spribe", badge: null,   players: 621,  route: "/dtx/dice" },
  { id: "hilo",         name: "Hi-Lo",        icon: "🃏", color: "#00ff88", section: "spribe", badge: "NEW",  players: 389,  route: "/dtx/hilo" },
  { id: "wheel-game",   name: "Wheel",        icon: "🎡", color: "#ffcc00", section: "spribe", badge: "NEW",  players: 445,  route: "/dtx/wheel-game" },
  { id: "limbo",        name: "Limbo",        icon: "📈", color: "#ff44aa", section: "spribe", badge: null,   players: 512,  route: "/dtx/limbo" },
  { id: "keno",         name: "Keno",         icon: "🔢", color: "#00d4ff", section: "spribe", badge: "NEW",  players: 423,  route: "/dtx/keno" },
  { id: "coinflip",     name: "Coinflip",     icon: "🪙", color: "#ffcc00", section: "spribe", badge: "NEW",  players: 318,  route: "/dtx/coinflip" },
  { id: "uono",         name: "UONO Slot",    icon: "🎰", color: "#ff44aa", section: "spribe", badge: "NEW",  players: 2104, route: "/dtx/uono" },
  // INDIAN
  { id: "cricket-x",    name: "CricketX",     icon: "🏏", color: "#ff8800", section: "indian", badge: "HOT",  players: 9871, route: "/dtx/cricket-x" },
  { id: "teen-patti",   name: "Teen Patti",   icon: "🎴", color: "#ff3399", section: "indian", badge: "HOT",  players: 4102, route: "/dtx/teen-patti" },
  { id: "rummy",        name: "Rummy",        icon: "🃏", color: "#8855ff", section: "indian", badge: "HOT",  players: 3201, route: "/dtx/rummy" },
  { id: "ludo",         name: "Ludo",         icon: "🎯", color: "#00cc66", section: "indian", badge: "NEW",  players: 2341, route: "/dtx/ludo" },
  { id: "dragon-tiger", name: "Dragon Tiger", icon: "🐉", color: "#ff4444", section: "indian", badge: "HOT",  players: 712,  route: "/dtx/dragon-tiger" },
  { id: "andar-bahar",  name: "Andar Bahar",  icon: "♠️", color: "#ff6600", section: "indian", badge: "HOT",  players: 1876, route: "/dtx/andar-bahar" },
  { id: "jhandi-munda", name: "Jhandi Munda", icon: "🎲", color: "#22c55e", section: "indian", badge: null,   players: 612,  route: "/dtx/jhandi-munda" },
  { id: "call-break",   name: "Call Break",   icon: "📞", color: "#06b6d4", section: "indian", badge: "NEW",  players: 504,  route: "/dtx/call-break" },
  { id: "blackjack",    name: "Blackjack",    icon: "♠️", color: "#00ff88", section: "indian", badge: null,   players: 1432, route: "/dtx/blackjack" },
  { id: "baccarat",     name: "Baccarat",     icon: "💎", color: "#ffcc00", section: "indian", badge: null,   players: 1107, route: "/dtx/baccarat" },
  // SLOTS
  { id: "gates-olympus",name: "Gates Olympus",icon: "⚡", color: "#8855ff", section: "slots",  badge: "HOT",  players: 3401, route: "/dtx/gates-olympus" },
  { id: "sweet-bonanza",name: "Sweet Bonanza",icon: "🍬", color: "#ff44aa", section: "slots",  badge: "HOT",  players: 2108, route: "/dtx/sweet-bonanza" },
  { id: "fruit-party",  name: "Fruit Party",  icon: "🍓", color: "#ff6699", section: "slots",  badge: "NEW",  players: 1203, route: "/dtx/fruit-party" },
  { id: "big-bass",     name: "Big Bass",     icon: "🐟", color: "#0099ff", section: "slots",  badge: null,   players: 876,  route: "/dtx/big-bass" },
  { id: "starlight",    name: "Starlight",    icon: "⭐", color: "#8855ff", section: "slots",  badge: "NEW",  players: 654,  route: "/dtx/starlight" },
  { id: "wolf-gold",    name: "Wolf Gold",    icon: "🐺", color: "#ff8800", section: "slots",  badge: null,   players: 432,  route: "/dtx/wolf-gold" },
  { id: "wild-ape",     name: "Wild Ape",     icon: "🐒", color: "#ff8800", section: "slots",  badge: "HOT",  players: 1842, route: "/dtx/wild-ape" },
  { id: "book-of-dead", name: "Book of Dead", icon: "📖", color: "#f59e0b", section: "slots",  badge: null,   players: 1320, route: "/dtx/book-of-dead" },
  { id: "starburst",    name: "Starburst",    icon: "💫", color: "#a855f7", section: "slots",  badge: null,   players: 1108, route: "/dtx/starburst" },
  { id: "buffalo-king", name: "Buffalo King", icon: "🦬", color: "#b45309", section: "slots",  badge: "HOT",  players: 980,  route: "/dtx/buffalo-king" },
  // LIVE
  { id: "crazy-time",     name: "Crazy Time",     icon: "🎪", color: "#ff44aa", section: "live", badge: "LIVE", players: 8103, route: "/dtx/crazy-time" },
  { id: "live-roulette",  name: "Live Roulette",  icon: "🔴", color: "#ff3355", section: "live", badge: "LIVE", players: 5621, route: "/dtx/live-roulette" },
  { id: "live-blackjack", name: "Live Blackjack", icon: "🖤", color: "#00ff88", section: "live", badge: "LIVE", players: 3204, route: "/dtx/live-blackjack" },
  { id: "live-baccarat",  name: "Live Baccarat",  icon: "💎", color: "#ffcc00", section: "live", badge: "LIVE", players: 2891, route: "/dtx/live-baccarat" },
  { id: "monopoly-live",  name: "Monopoly Live",  icon: "🎩", color: "#0099ff", section: "live", badge: "LIVE", players: 4502, route: "/dtx/monopoly-live" },
  // SPORTS
  { id: "football",    name: "Football",    icon: "⚽", color: "#00ff88", section: "sports", badge: null,   players: 12043, route: "/dtx/football" },
  { id: "ipl-cricket", name: "IPL Cricket", icon: "🏏", color: "#ff8800", section: "sports", badge: "LIVE", players: 9871,  route: "/dtx/ipl-cricket" },
  { id: "basketball",  name: "Basketball",  icon: "🏀", color: "#ff6600", section: "sports", badge: null,   players: 3421,  route: "/dtx/basketball" },
  { id: "tennis",      name: "Tennis",      icon: "🎾", color: "#84cc16", section: "sports", badge: null,   players: 2104,  route: "/dtx/tennis" },
  { id: "e-sports",    name: "E-Sports",    icon: "🕹️", color: "#8855ff", section: "sports", badge: "NEW",  players: 5602,  route: "/dtx/e-sports" },
  { id: "kabaddi",     name: "Kabaddi",     icon: "🤼", color: "#ef4444", section: "sports", badge: null,   players: 1820,  route: "/dtx/kabaddi" },
  // FISHING — all coming soon
  { id: "happy-fishing",  name: "Happy Fishing", icon: "🎣", color: "#0ea5e9", section: "fishing", badge: "NEW", players: 1202, route: "/dtx/happy-fishing" },
  { id: "ocean-king",     name: "Ocean King",    icon: "🌊", color: "#0284c7", section: "fishing", badge: "HOT", players: 2104, route: "/dtx/ocean-king" },
  { id: "fish-hunter",    name: "Fish Hunter",   icon: "🐠", color: "#06b6d4", section: "fishing", badge: null,  players: 821,  route: "/dtx/fish-hunter" },
  { id: "deep-sea",       name: "Deep Sea",      icon: "🦈", color: "#1e40af", section: "fishing", badge: null,  players: 542,  route: "/dtx/deep-sea" },
  { id: "bomb-fishing",   name: "Bomb Fishing",  icon: "💣", color: "#dc2626", section: "fishing", badge: "HOT", players: 911,  route: "/dtx/bomb-fishing" },
  { id: "dragon-king",    name: "Dragon King",   icon: "🐉", color: "#f97316", section: "fishing", badge: null,  players: 401,  route: "/dtx/dragon-king" },
];

export const GAMES_BY_ID: Record<string, Game> = Object.fromEntries(
  GAMES.map((g) => [g.id, g])
);

export function getGame(id: string): Game | undefined {
  return GAMES_BY_ID[id];
}
