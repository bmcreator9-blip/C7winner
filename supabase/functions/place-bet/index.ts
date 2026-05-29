import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createHmac } from "https://deno.land/std@0.177.0/node/crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function getAuthUserId(req: Request, supabase: any): Promise<string> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    throw new Error("Unauthorized: missing auth token");
  }
  const token = authHeader.replace("Bearer ", "");
  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData?.user?.id) {
    throw new Error("Unauthorized: invalid token");
  }
  const userId = userData.user.id;
  const { data: prof } = await supabase.from("profiles").select("account_status").eq("id", userId).single();
  if (prof && prof.account_status && prof.account_status !== "active") {
    throw new Error("Account suspended");
  }
  return userId;
}

function generateResult(serverSeed: string, clientSeed: string, nonce: number): number {
  const hmac = createHmac("sha256", serverSeed);
  hmac.update(`${clientSeed}:${nonce}`);
  const hex = hmac.digest("hex");
  const int = parseInt(hex.substring(0, 8), 16);
  return int / 0xFFFFFFFF;
}

// --- Game calculations ---

function calculateCrashPoint(raw: number): number {
  const houseEdge = 0.04;
  return Math.max(1.0, Math.floor((1 / (1 - raw * (1 - houseEdge))) * 100) / 100);
}

function calculateDiceResult(raw: number): number {
  return Math.floor(raw * 10001) / 100;
}

function calculateMinesResult(raw: number, totalTiles: number, mineCount: number): number[] {
  const positions: number[] = [];
  let seed = raw;
  while (positions.length < mineCount) {
    seed = (seed * 16807 + 0.5) % 1;
    const pos = Math.floor(seed * totalTiles);
    if (!positions.includes(pos)) positions.push(pos);
  }
  return positions;
}

function calculateCoinFlip(raw: number): string {
  return raw < 0.5 ? "heads" : "tails";
}

function calculatePlinkoSlot(raw: number, slots: number): number {
  let position = 0;
  let seed = raw;
  for (let i = 0; i < 12; i++) {
    seed = (seed * 16807 + 0.5) % 1;
    position += seed < 0.5 ? -1 : 1;
  }
  const normalized = (position + 12) / 24;
  return Math.min(slots - 1, Math.floor(normalized * slots));
}

function calculateLimboMultiplier(raw: number): number {
  const houseEdge = 0.04;
  return Math.max(1.0, Math.floor((1 / (1 - raw * (1 - houseEdge))) * 100) / 100);
}

function calculateWheelSegment(raw: number, segmentCount: number): number {
  return Math.floor(raw * segmentCount);
}

function calculateKenoDrawn(raw: number, gridSize: number, drawCount: number): number[] {
  const drawn: number[] = [];
  let seed = raw;
  while (drawn.length < drawCount) {
    seed = (seed * 16807 + 0.5) % 1;
    const num = Math.floor(seed * gridSize) + 1;
    if (!drawn.includes(num)) drawn.push(num);
  }
  return drawn;
}

function calculateHiloCard(raw: number): number {
  return Math.floor(raw * 52) + 1;
}

// Stream of independent floats from the same seed (for multi-card games)
function rngStream(serverSeed: string, clientSeed: string, nonce: number): () => number {
  let i = 0;
  return () => {
    const hmac = createHmac("sha256", serverSeed);
    hmac.update(`${clientSeed}:${nonce}:${i++}`);
    const hex = hmac.digest("hex");
    return parseInt(hex.substring(0, 8), 16) / 0xFFFFFFFF;
  };
}

// --- Slots: 3 reels x 7 symbols. 3-of-a-kind pays. ---
const SLOT_SYMBOLS = ["🍒", "🍋", "🍊", "🔔", "⭐", "💎", "7️⃣"];
const SLOT_PAYOUTS: Record<string, number> = { "🍒": 5, "🍋": 8, "🍊": 10, "🔔": 15, "⭐": 25, "💎": 50, "7️⃣": 100 };
function calcSlots(rng: () => number) {
  const reels = [0, 1, 2].map(() => SLOT_SYMBOLS[Math.floor(rng() * SLOT_SYMBOLS.length)]);
  const allSame = reels[0] === reels[1] && reels[1] === reels[2];
  const twoSame = !allSame && (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]);
  const multiplier = allSame ? SLOT_PAYOUTS[reels[0]] : twoSame ? 1.5 : 0;
  return { reels, multiplier, isWin: multiplier > 0 };
}

// --- Roulette: 0-36, single zero. Bets: red/black/green/number ---
const ROULETTE_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
function calcRoulette(rng: () => number, betType: string, betValue: number | string) {
  const number = Math.floor(rng() * 37);
  const color = number === 0 ? "green" : ROULETTE_RED.has(number) ? "red" : "black";
  let multiplier = 0;
  if (betType === "color") {
    if ((betValue === "red" || betValue === "black") && color === betValue) multiplier = 1.92;
    else if (betValue === "green" && color === "green") multiplier = 14;
  } else if (betType === "number") {
    if (Number(betValue) === number) multiplier = 35;
  } else if (betType === "even" && number !== 0 && number % 2 === 0) multiplier = 1.92;
  else if (betType === "odd" && number % 2 === 1) multiplier = 1.92;
  else if (betType === "low" && number >= 1 && number <= 18) multiplier = 1.92;
  else if (betType === "high" && number >= 19 && number <= 36) multiplier = 1.92;
  return { number, color, multiplier, isWin: multiplier > 0 };
}

// --- Card helpers (52-card deck, no replacement) ---
function buildDeck(rng: () => number) {
  const deck: number[] = []; // 0..51, value = i % 13 + 1 (1=A, 11=J, 12=Q, 13=K), suit = floor(i/13)
  for (let i = 0; i < 52; i++) deck.push(i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}
function bjValue(card: number) {
  const v = (card % 13) + 1;
  if (v === 1) return 11;
  return v >= 10 ? 10 : v;
}
function bjScore(cards: number[]) {
  let total = cards.reduce((s, c) => s + bjValue(c), 0);
  let aces = cards.filter((c) => (c % 13) + 1 === 1).length;
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return total;
}
function bcValue(card: number) {
  const v = (card % 13) + 1;
  if (v >= 10) return 0;
  return v;
}

function calcBlackjack(rng: () => number) {
  const deck = buildDeck(rng);
  const player = [deck[0], deck[2]];
  const dealer = [deck[1], deck[3]];
  let idx = 4;
  // Auto-strategy: player hits until 17+
  while (bjScore(player) < 17) player.push(deck[idx++]);
  // Dealer hits until 17+
  while (bjScore(dealer) < 17) dealer.push(deck[idx++]);
  const ps = bjScore(player), ds = bjScore(dealer);
  const playerBJ = player.length === 2 && ps === 21;
  const dealerBJ = dealer.length === 2 && ds === 21;
  let multiplier = 0;
  let outcome = "lose";
  if (ps > 21) { multiplier = 0; outcome = "bust"; }
  else if (playerBJ && !dealerBJ) { multiplier = 2.5; outcome = "blackjack"; }
  else if (ds > 21 || ps > ds) { multiplier = 1.92; outcome = "win"; }
  else if (ps === ds) { multiplier = 1; outcome = "push"; }
  return { player, dealer, player_score: ps, dealer_score: ds, multiplier, isWin: multiplier >= 1.92, outcome };
}

// --- Teen Patti (3-card poker) — rank 0=high card, 5=trail ---
function tpRank(cards: number[]) {
  const vals = cards.map((c) => (c % 13) + 1).sort((a, b) => a - b);
  const suits = cards.map((c) => Math.floor(c / 13));
  const trail = vals[0] === vals[1] && vals[1] === vals[2];
  const flush = suits[0] === suits[1] && suits[1] === suits[2];
  const seq = (vals[1] === vals[0] + 1 && vals[2] === vals[1] + 1) ||
              (vals[0] === 1 && vals[1] === 12 && vals[2] === 13);
  const pair = !trail && (vals[0] === vals[1] || vals[1] === vals[2]);
  if (trail) return { rank: 5, high: vals[2] };
  if (seq && flush) return { rank: 4, high: vals[2] };
  if (seq) return { rank: 3, high: vals[2] };
  if (flush) return { rank: 2, high: vals[2] };
  if (pair) return { rank: 1, high: vals[1] === vals[2] ? vals[1] : vals[0] };
  return { rank: 0, high: vals[2] };
}
function calcTeenPatti(rng: () => number) {
  const deck = buildDeck(rng);
  const player = [deck[0], deck[2], deck[4]];
  const dealer = [deck[1], deck[3], deck[5]];
  const p = tpRank(player), d = tpRank(dealer);
  const playerWins = p.rank > d.rank || (p.rank === d.rank && p.high > d.high);
  const tie = p.rank === d.rank && p.high === d.high;
  const multiplier = tie ? 1 : playerWins ? 1.95 : 0;
  return { player, dealer, player_rank: p.rank, dealer_rank: d.rank, outcome: tie ? "tie" : playerWins ? "win" : "lose", multiplier, isWin: multiplier >= 1.95 };
}

// --- Andar Bahar ---
function calcAndarBahar(rng: () => number, side: string) {
  const deck = buildDeck(rng);
  const joker = deck[0];
  const jokerRank = (joker % 13) + 1;
  const andar: number[] = [];
  const bahar: number[] = [];
  let winningSide: "andar" | "bahar" = "andar";
  let idx = 1;
  let turn: "andar" | "bahar" = "andar";
  while (idx < 52) {
    const card = deck[idx++];
    if (turn === "andar") andar.push(card); else bahar.push(card);
    if ((card % 13) + 1 === jokerRank) { winningSide = turn; break; }
    turn = turn === "andar" ? "bahar" : "andar";
  }
  const isWin = side === winningSide;
  const multiplier = isWin ? (winningSide === "andar" ? 1.9 : 2.0) : 0;
  return { joker, andar, bahar, winning_side: winningSide, side, multiplier, isWin };
}

// --- Dragon Tiger ---
function calcDragonTiger(rng: () => number, side: string) {
  const deck = buildDeck(rng);
  const dragon = deck[0];
  const tiger = deck[1];
  const dr = (dragon % 13) + 1;
  const tr = (tiger % 13) + 1;
  const winner = dr > tr ? "dragon" : tr > dr ? "tiger" : "tie";
  let multiplier = 0;
  if (side === winner) multiplier = winner === "tie" ? 8 : 1.95;
  else if (winner === "tie") multiplier = 0.5; // half-back on tie for side bets
  return { dragon, tiger, dragon_rank: dr, tiger_rank: tr, winner, side, multiplier, isWin: multiplier >= 1.95 };
}

// --- Rummy (simplified): 5 cards each, score by pairs/sets/runs ---
function rummyScore(cards: number[]) {
  const vals = cards.map((c) => (c % 13) + 1).sort((a, b) => a - b);
  const suits = cards.map((c) => Math.floor(c / 13));
  let score = vals.reduce((s, v) => s + v, 0);
  // pair bonus
  const counts: Record<number, number> = {};
  for (const v of vals) counts[v] = (counts[v] || 0) + 1;
  for (const c of Object.values(counts)) {
    if (c === 2) score += 15;
    if (c === 3) score += 40;
    if (c === 4) score += 100;
  }
  // run bonus
  let run = 1, maxRun = 1;
  for (let i = 1; i < vals.length; i++) {
    if (vals[i] === vals[i - 1] + 1) { run++; maxRun = Math.max(maxRun, run); }
    else if (vals[i] !== vals[i - 1]) run = 1;
  }
  if (maxRun >= 3) score += maxRun * 12;
  // flush bonus
  if (suits.every((s) => s === suits[0])) score += 30;
  return score;
}
function calcRummy(rng: () => number) {
  const deck = buildDeck(rng);
  const player = deck.slice(0, 5);
  const dealer = deck.slice(5, 10);
  const ps = rummyScore(player), ds = rummyScore(dealer);
  const playerWins = ps > ds;
  const tie = ps === ds;
  const multiplier = tie ? 1 : playerWins ? 1.95 : 0;
  return { player, dealer, player_score: ps, dealer_score: ds, outcome: tie ? "tie" : playerWins ? "win" : "lose", multiplier, isWin: multiplier >= 1.95 };
}

function calcBaccarat(rng: () => number, betSide: string) {
  const deck = buildDeck(rng);
  const player = [deck[0], deck[2]];
  const banker = [deck[1], deck[3]];
  let idx = 4;
  let pTotal = (bcValue(player[0]) + bcValue(player[1])) % 10;
  let bTotal = (bcValue(banker[0]) + bcValue(banker[1])) % 10;
  // Natural 8/9 → no draw
  if (pTotal < 8 && bTotal < 8) {
    let pThird: number | null = null;
    if (pTotal <= 5) { pThird = deck[idx++]; player.push(pThird); pTotal = (pTotal + bcValue(pThird)) % 10; }
    // Banker draw rules (simplified)
    const bDraw = pThird === null
      ? bTotal <= 5
      : bTotal <= 2 ||
        (bTotal === 3 && bcValue(pThird) !== 8) ||
        (bTotal === 4 && bcValue(pThird) >= 2 && bcValue(pThird) <= 7) ||
        (bTotal === 5 && bcValue(pThird) >= 4 && bcValue(pThird) <= 7) ||
        (bTotal === 6 && bcValue(pThird) >= 6 && bcValue(pThird) <= 7);
    if (bDraw) { const c = deck[idx++]; banker.push(c); bTotal = (bTotal + bcValue(c)) % 10; }
  }
  const winner = pTotal > bTotal ? "player" : bTotal > pTotal ? "banker" : "tie";
  let multiplier = 0;
  if (betSide === winner) {
    if (winner === "player") multiplier = 2;
    else if (winner === "banker") multiplier = 1.95;
    else multiplier = 9;
  } else if (winner === "tie" && (betSide === "player" || betSide === "banker")) {
    multiplier = 1; // push on tie for side bets
  }
  return { player, banker, player_total: pTotal, banker_total: bTotal, winner, multiplier, isWin: multiplier >= 1.95 };
}

// --- Keno payout table ---
function getKenoMultiplier(numPicks: number, hits: number): number {
  const table: Record<number, Record<number, number>> = {
    1: { 1: 3.75 },
    2: { 1: 1, 2: 8.5 },
    3: { 1: 0, 2: 2.5, 3: 25 },
    4: { 1: 0, 2: 1.5, 3: 8, 4: 75 },
    5: { 1: 0, 2: 1, 3: 3.5, 4: 18, 5: 200 },
    6: { 1: 0, 2: 0, 3: 2.5, 4: 8, 5: 50, 6: 500 },
    7: { 1: 0, 2: 0, 3: 1.5, 4: 5, 5: 20, 6: 100, 7: 1000 },
    8: { 1: 0, 2: 0, 3: 1, 4: 3, 5: 12, 6: 50, 7: 250, 8: 2000 },
    9: { 1: 0, 2: 0, 3: 0, 4: 2, 5: 6, 6: 25, 7: 100, 8: 500, 9: 5000 },
    10: { 1: 0, 2: 0, 3: 0, 4: 1.5, 5: 4, 6: 15, 7: 50, 8: 250, 9: 1000, 10: 10000 },
  };
  return table[numPicks]?.[hits] ?? 0;
}

// --- Wheel segments ---
const WHEEL_MULTIPLIERS = [0, 1.2, 0, 1.5, 0, 2, 0, 3, 0, 5, 0, 1.2, 0, 1.5, 0, 2, 0, 10, 0, 1.5];

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // SECURITY: Always derive userId from verified JWT — never trust client-provided userId
    const userId = await getAuthUserId(req, supabase);

    const body = await req.json();
    const { bet_amount, game_params } = body;

    // --- Normalize game slug + resolve aliases to canonical engine handler ---
    // Frontend uses kebab-case slugs (e.g. "teen-patti", "aviator", "happy-fishing").
    // The internal switch below uses snake_case canonicals (e.g. "teen_patti").
    // Anything not in ALIAS_MAP falls through with its normalized name.
    const rawType = String(body.game_type || "").toLowerCase().replace(/_/g, "-");
    const ALIAS_MAP: Record<string, string> = {
      // crash family
      "crash": "crash", "aviator": "crash", "aviator-2": "crash", "jetx": "crash",
      "aviatrix": "crash", "canado": "crash", "zeppelin": "crash", "cricket-x": "crash",
      "ipl-cricket": "crash",
      // instant
      "mines": "mines", "dice": "dice", "plinko": "plinko", "wheel": "wheel",
      "limbo": "limbo", "hilo": "hilo", "keno": "keno", "coinflip": "coinflip",
      "jhandi-munda": "dice",
      // slots
      "slots": "slots",
      "wild-ape": "slots", "gates-olympus": "slots", "sweet-bonanza": "slots",
      "fruit-party": "slots", "big-bass": "slots", "starlight": "slots",
      "wolf-gold": "slots", "book-of-dead": "slots", "starburst": "slots",
      "buffalo-king": "slots",
      // cards
      "teen-patti": "teen_patti", "andar-bahar": "andar_bahar",
      "dragon-tiger": "dragon_tiger", "blackjack": "blackjack",
      "baccarat": "baccarat", "rummy": "rummy", "ludo": "rummy",
      "call-break": "rummy",
      "roulette": "roulette",
      // fishing
      "happy-fishing": "fishing", "ocean-king": "fishing", "fish-hunter": "fishing",
      "deep-sea": "fishing", "bomb-fishing": "fishing", "dragon-king": "fishing",
      // hilo sub-actions (kebab from frontend) → snake for hilo handler below
      "hilo-guess": "hilo_guess", "hilo-cashout": "hilo_cashout",
    };
    const game_type = ALIAS_MAP[rawType] ?? rawType.replace(/-/g, "_");

    // SECURITY: Enforce admin maintenance/game toggles server-side. Frontend
    // checks alone are insufficient — clients can call this endpoint directly.
    const { data: cfg } = await supabase
      .from("admin_casino_config")
      .select("maintenance_mode, min_bet, max_bet, game_enabled_crash, game_enabled_mines, game_enabled_plinko, game_enabled_dice, game_enabled_coinflip, game_enabled_limbo, game_enabled_wheel, game_enabled_keno, game_enabled_hilo")
      .eq("id", "default")
      .maybeSingle();
    if (cfg?.maintenance_mode) {
      return new Response(JSON.stringify({ success: false, error: "Casino is in maintenance mode" }), {
        status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const baseGame = String(game_type || "").split("_")[0]; // hilo_guess/hilo_cashout → hilo
    const enabledKey = `game_enabled_${baseGame}` as keyof typeof cfg;
    if (cfg && baseGame && Object.prototype.hasOwnProperty.call(cfg, enabledKey) && (cfg as any)[enabledKey] === false) {
      return new Response(JSON.stringify({ success: false, error: `Game '${baseGame}' is currently disabled` }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const minBet = Number(cfg?.min_bet ?? 0.10);
    const maxBet = Number(cfg?.max_bet ?? 10000);

    // Rate limit: max 10 bets per minute
    const { data: rateLimitOk } = await supabase.rpc("check_bet_rate_limit", { p_user_id: userId });
    if (rateLimitOk === false) {
      return new Response(JSON.stringify({ success: false, error: "Rate limited: max 10 bets per minute" }), {
        status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // --- Hi-Lo guess/cashout (no bet deduction) ---
    if (game_type === "hilo_guess" || game_type === "hilo_cashout") {
      const sessionId = game_params?.session_id;
      if (!sessionId) throw new Error("Missing session_id");

      const { data: session } = await supabase
        .from("game_sessions")
        .select("*")
        .eq("id", sessionId)
        .eq("user_id", userId)
        .eq("status", "active")
        .single();
      if (!session) throw new Error("No active session");

      if (game_type === "hilo_cashout") {
        const currentMult = (session.game_data as any).current_multiplier || 1;
        const payout = session.bet_amount * currentMult;
        const profit = payout - session.bet_amount;

        await supabase.from("game_sessions").update({
          status: "completed", multiplier: currentMult, payout, profit,
          completed_at: new Date().toISOString(),
        }).eq("id", sessionId);

        if (payout > 0) {
          await supabase.rpc("update_casino_balance", {
            p_user_id: userId, p_amount: payout, p_type: "win",
            p_reference_id: sessionId, p_description: `hilo cashout @ ${currentMult}x`,
          });
        }

        return new Response(JSON.stringify({ success: true, payout, multiplier: currentMult, is_win: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // hilo_guess
      const guess = game_params?.guess;
      const gameData = session.game_data as any;
      const currentCard = gameData.current_card;
      // Atomic nonce reservation (prevents duplicate outcomes from concurrent requests)
      const { data: reservedRows } = await supabase.rpc("reserve_fair_seed_nonce", { p_user_id: userId });
      const seed = Array.isArray(reservedRows) ? reservedRows[0] : reservedRows;
      if (!seed) throw new Error("No active seed");

      const raw = generateResult(seed.server_seed, seed.client_seed, seed.reserved_nonce);
      const nextCard = calculateHiloCard(raw);
      const currentRank = ((currentCard - 1) % 13) + 1;
      const nextRank = ((nextCard - 1) % 13) + 1;
      const correct = guess === "higher" ? nextRank >= currentRank : nextRank <= currentRank;

      if (correct) {
        const streak = (gameData.streak || 0) + 1;
        const newMult = Math.floor((gameData.current_multiplier || 1) * 1.4 * 100) / 100;
        await supabase.from("game_sessions").update({
          game_data: { ...gameData, current_card: nextCard, streak, current_multiplier: newMult, history: [...(gameData.history || []), nextCard] },
        }).eq("id", sessionId);

        return new Response(JSON.stringify({ success: true, result: { next_card: nextCard, correct: true, current_multiplier: newMult } }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      } else {
        await supabase.from("game_sessions").update({
          status: "completed", multiplier: 0, payout: 0, profit: -session.bet_amount,
          completed_at: new Date().toISOString(),
          game_data: { ...gameData, current_card: nextCard, history: [...(gameData.history || []), nextCard] },
        }).eq("id", sessionId);

        return new Response(JSON.stringify({ success: true, result: { next_card: nextCard, correct: false, current_multiplier: 0 } }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // --- Standard bet flow ---
    if (bet_amount <= 0) throw new Error("Invalid bet amount");
    if (bet_amount < minBet) throw new Error(`Minimum bet is ${minBet} USDT`);
    if (bet_amount > maxBet) throw new Error(`Maximum bet is ${maxBet} USDT`);

    // Atomic nonce reservation (prevents duplicate outcomes from concurrent requests)
    let reservedSeed: { seed_id: string; server_seed: string; server_seed_hash: string; client_seed: string; reserved_nonce: number } | null = null;
    {
      const { data: reservedRows } = await supabase.rpc("reserve_fair_seed_nonce", { p_user_id: userId });
      reservedSeed = (Array.isArray(reservedRows) ? reservedRows[0] : reservedRows) ?? null;
      if (!reservedSeed) {
        // No active seed yet — create one then reserve atomically
        const serverSeed = crypto.randomUUID() + crypto.randomUUID();
        const hash = createHmac("sha256", serverSeed).digest("hex");
        await supabase
          .from("fair_seeds")
          .insert({ user_id: userId, server_seed: serverSeed, server_seed_hash: hash, client_seed: "default", nonce: 0 });
        const { data: again } = await supabase.rpc("reserve_fair_seed_nonce", { p_user_id: userId });
        reservedSeed = (Array.isArray(again) ? again[0] : again) ?? null;
        if (!reservedSeed) throw new Error("Failed to reserve fair seed nonce");
      }
    }
    const activeSeed = {
      id: reservedSeed.seed_id,
      server_seed: reservedSeed.server_seed,
      server_seed_hash: reservedSeed.server_seed_hash,
      client_seed: reservedSeed.client_seed,
      nonce: reservedSeed.reserved_nonce,
    };

    const rawResult = generateResult(activeSeed.server_seed, activeSeed.client_seed, activeSeed.nonce);

    let gameResult: Record<string, unknown> = {};
    let multiplier = 0;
    let isWin = false;

    switch (game_type) {
      case "crash": {
        const crashPoint = calculateCrashPoint(rawResult);
        const cashoutAt = game_params?.auto_cashout || null;
        isWin = cashoutAt ? crashPoint >= cashoutAt : false;
        multiplier = isWin ? cashoutAt : 0;
        gameResult = { crash_point: crashPoint, cashout_at: cashoutAt };
        break;
      }
      case "dice": {
        const diceResult = calculateDiceResult(rawResult);
        const target = game_params?.target || 50;
        const isOver = game_params?.is_over !== false;
        isWin = isOver ? diceResult > target : diceResult < target;
        const winChance = isOver ? (100 - target) / 100 : target / 100;
        multiplier = isWin ? Math.floor((0.96 / winChance) * 100) / 100 : 0;
        gameResult = { result: diceResult, target, is_over: isOver };
        break;
      }
      case "mines": {
        const mineCount = game_params?.mine_count || 3;
        if (!Number.isInteger(mineCount) || mineCount < 1 || mineCount > 24) throw new Error("Mine count must be 1-24");
        const minePositions = calculateMinesResult(rawResult, 25, mineCount);
        gameResult = { mine_count: mineCount, mine_positions: minePositions };
        multiplier = 0;
        break;
      }
      case "coinflip": {
        const flipResult = calculateCoinFlip(rawResult);
        const choice = game_params?.choice || "heads";
        isWin = flipResult === choice;
        multiplier = isWin ? 1.92 : 0;
        gameResult = { result: flipResult, choice };
        break;
      }
      case "plinko": {
        const riskMultipliers: Record<string, number[]> = {
          low: [1.2, 1.1, 1.0, 0.8, 0.5, 0.3, 0.5, 0.8, 1.0, 1.1, 1.2],
          medium: [3.0, 1.5, 1.2, 0.8, 0.5, 0.2, 0.5, 0.8, 1.2, 1.5, 3.0],
          high: [10, 3.0, 1.5, 0.8, 0.3, 0.1, 0.3, 0.8, 1.5, 3.0, 10],
        };
        const risk = game_params?.risk || "medium";
        const mults = riskMultipliers[risk] || riskMultipliers.medium;
        const slotIndex = calculatePlinkoSlot(rawResult, mults.length);
        multiplier = mults[slotIndex];
        isWin = multiplier > 1;
        gameResult = { slot_index: slotIndex, risk, multiplier };
        break;
      }
      case "limbo": {
        const resultMult = calculateLimboMultiplier(rawResult);
        const targetMult = game_params?.target_multiplier || 2;
        if (typeof targetMult !== "number" || targetMult < 1.01 || targetMult > 1000000) throw new Error("Target multiplier must be 1.01-1,000,000");
        isWin = resultMult >= targetMult;
        multiplier = isWin ? targetMult : 0;
        gameResult = { result_multiplier: resultMult, target_multiplier: targetMult };
        break;
      }
      case "wheel": {
        const segIdx = calculateWheelSegment(rawResult, WHEEL_MULTIPLIERS.length);
        multiplier = WHEEL_MULTIPLIERS[segIdx];
        isWin = multiplier > 0;
        gameResult = { segment_index: segIdx, multiplier };
        break;
      }
      case "keno": {
        const picks: number[] = game_params?.picks || [];
        const numPicks = picks.length;
        if (numPicks < 1 || numPicks > 10) throw new Error("Pick 1-10 numbers");
        for (const p of picks) {
          if (!Number.isInteger(p) || p < 1 || p > 40) throw new Error("Each pick must be an integer between 1 and 40");
        }
        if (new Set(picks).size !== numPicks) throw new Error("Picks must be unique");
        const drawnNumbers = calculateKenoDrawn(rawResult, 40, 10);
        const hits = picks.filter((p: number) => drawnNumbers.includes(p)).length;
        multiplier = getKenoMultiplier(numPicks, hits);
        isWin = multiplier > 0;
        gameResult = { drawn_numbers: drawnNumbers, picks, hits, num_picks: numPicks };
        break;
      }
      case "hilo": {
        const startingCard = calculateHiloCard(rawResult);
        gameResult = { starting_card: startingCard, current_card: startingCard, streak: 0, current_multiplier: 1, history: [startingCard] };
        multiplier = 0;
        break;
      }
      case "slots": {
        const rng = rngStream(activeSeed.server_seed, activeSeed.client_seed, activeSeed.nonce);
        const r = calcSlots(rng);
        multiplier = r.multiplier; isWin = r.isWin; gameResult = { reels: r.reels };
        break;
      }
      case "roulette": {
        const rng = rngStream(activeSeed.server_seed, activeSeed.client_seed, activeSeed.nonce);
        const betType = String(game_params?.bet_type || "color");
        const betValue = game_params?.bet_value ?? "red";
        const r = calcRoulette(rng, betType, betValue);
        multiplier = r.multiplier; isWin = r.isWin;
        gameResult = { number: r.number, color: r.color, bet_type: betType, bet_value: betValue };
        break;
      }
      case "blackjack": {
        const rng = rngStream(activeSeed.server_seed, activeSeed.client_seed, activeSeed.nonce);
        const r = calcBlackjack(rng);
        multiplier = r.multiplier; isWin = r.isWin;
        gameResult = { player: r.player, dealer: r.dealer, player_score: r.player_score, dealer_score: r.dealer_score, outcome: r.outcome };
        break;
      }
      case "baccarat": {
        const rng = rngStream(activeSeed.server_seed, activeSeed.client_seed, activeSeed.nonce);
        const side = String(game_params?.side || "player");
        const r = calcBaccarat(rng, side);
        multiplier = r.multiplier; isWin = r.isWin;
        gameResult = { player: r.player, banker: r.banker, player_total: r.player_total, banker_total: r.banker_total, winner: r.winner, side };
        break;
      }
      case "teen_patti": {
        const rng = rngStream(activeSeed.server_seed, activeSeed.client_seed, activeSeed.nonce);
        const r = calcTeenPatti(rng);
        multiplier = r.multiplier; isWin = r.isWin;
        gameResult = { player: r.player, dealer: r.dealer, player_rank: r.player_rank, dealer_rank: r.dealer_rank, outcome: r.outcome };
        break;
      }
      case "andar_bahar": {
        const rng = rngStream(activeSeed.server_seed, activeSeed.client_seed, activeSeed.nonce);
        const side = String(game_params?.side || "andar");
        if (side !== "andar" && side !== "bahar") throw new Error("side must be andar or bahar");
        const r = calcAndarBahar(rng, side);
        multiplier = r.multiplier; isWin = r.isWin;
        gameResult = { joker: r.joker, andar: r.andar, bahar: r.bahar, winning_side: r.winning_side, side: r.side };
        break;
      }
      case "dragon_tiger": {
        const rng = rngStream(activeSeed.server_seed, activeSeed.client_seed, activeSeed.nonce);
        const side = String(game_params?.side || "dragon");
        if (!["dragon", "tiger", "tie"].includes(side)) throw new Error("side must be dragon, tiger, or tie");
        const r = calcDragonTiger(rng, side);
        multiplier = r.multiplier; isWin = r.isWin;
        gameResult = { dragon: r.dragon, tiger: r.tiger, dragon_rank: r.dragon_rank, tiger_rank: r.tiger_rank, winner: r.winner, side: r.side };
        break;
      }
      case "rummy": {
        const rng = rngStream(activeSeed.server_seed, activeSeed.client_seed, activeSeed.nonce);
        const r = calcRummy(rng);
        multiplier = r.multiplier; isWin = r.isWin;
        gameResult = { player: r.player, dealer: r.dealer, player_score: r.player_score, dealer_score: r.dealer_score, outcome: r.outcome };
        break;
      }
      case "fishing": {
        // Cast → catch one fish weighted by rarity. All 6 fishing slugs share this engine.
        const theme = String(game_params?.theme || "ocean");
        const fishTable = [
          { id: "minnow",    name: "Minnow",      icon: "🐟", mult: 1.5, chance: 0.40 },
          { id: "salmon",    name: "Salmon",      icon: "🐠", mult: 3.0, chance: 0.30 },
          { id: "swordfish", name: "Swordfish",   icon: "🗡️", mult: 8.0, chance: 0.20 },
          { id: "shark",     name: "Shark",       icon: "🦈", mult: 20,  chance: 0.08 },
          { id: "dragon",    name: "Dragon Fish", icon: "🐉", mult: 50,  chance: 0.02 },
        ];
        let cum = 0;
        let caught = fishTable[0];
        for (const f of fishTable) { cum += f.chance; if (rawResult < cum) { caught = f; break; } }
        multiplier = caught.mult;
        isWin = multiplier >= 1.5;
        gameResult = { theme, fish: caught.id, fish_name: caught.name, fish_icon: caught.icon, multiplier };
        break;
      }
      default:
        throw new Error("Invalid game type");
    }

    const payout = multiplier > 0 ? bet_amount * multiplier : 0;
    const profit = payout - bet_amount;

    // Ensure wallet exists for new users + pre-check balance with a clean error code
    const { data: existingWallet } = await supabase
      .from("casino_wallets")
      .select("balance")
      .eq("user_id", userId)
      .eq("currency", "USDT")
      .maybeSingle();

    if (!existingWallet) {
      await supabase.from("casino_wallets").insert({
        user_id: userId, balance: 0, currency: "USDT",
      });
      return new Response(JSON.stringify({
        success: false,
        code: "INSUFFICIENT_BALANCE",
        have: 0,
        need: bet_amount,
        error: "Please deposit to play",
      }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const haveBalance = Number(existingWallet.balance ?? 0);
    if (haveBalance < bet_amount) {
      return new Response(JSON.stringify({
        success: false,
        code: "INSUFFICIENT_BALANCE",
        have: haveBalance,
        need: bet_amount,
        error: `Insufficient balance. Have: $${haveBalance.toFixed(2)}, Need: $${bet_amount.toFixed(2)}`,
      }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Deduct bet
    const { error: balError } = await supabase.rpc("update_casino_balance", {
      p_user_id: userId, p_amount: -bet_amount, p_type: "bet", p_description: `${game_type} bet`,
    });
    if (balError) throw new Error(balError.message);

    // Contribute to progressive jackpots
    await supabase.rpc("increment_jackpots", { p_bet_amount: bet_amount });

    // Check for jackpot win (probability scales with bet size)
    let jackpotWin: { tier: string; amount: number } | null = null;
    // CSPRNG for jackpot roll (consistent with provably-fair game outcomes)
    const jackpotRoll = crypto.getRandomValues(new Uint32Array(1))[0] / 0xFFFFFFFF;
    const baseChance = bet_amount / 500000;
    const tiers = [
      { id: "minor", threshold: baseChance * 3 },
      { id: "major", threshold: baseChance * 1.5 },
      { id: "mega",  threshold: baseChance },
    ];
    for (const tier of tiers) {
      if (jackpotRoll < tier.threshold) {
        const { data: jp } = await supabase
          .from("jackpots").select("amount, label").eq("id", tier.id).single();
        if (jp && jp.amount > 0) {
          jackpotWin = { tier: tier.id, amount: jp.amount };
          await supabase.rpc("update_casino_balance", {
            p_user_id: userId, p_amount: jp.amount, p_type: "jackpot_win",
            p_description: `${jp.label} won!`,
          });
          await supabase.from("jackpot_wins").insert({
            user_id: userId, tier: tier.id, amount: jp.amount, game_type,
          });
          await supabase.from("jackpots").update({ amount: 0 }).eq("id", tier.id);
        }
        break;
      }
    }

    const isSessionGame = game_type === "mines" || game_type === "hilo";

    const { data: session, error: sessError } = await supabase
      .from("game_sessions")
      .insert({
        user_id: userId, game_type,
        status: isSessionGame ? "active" : "completed",
        server_seed: activeSeed.server_seed, server_seed_hash: activeSeed.server_seed_hash,
        client_seed: activeSeed.client_seed, nonce: activeSeed.nonce,
        bet_amount,
        multiplier: isSessionGame ? null : multiplier,
        payout: isSessionGame ? 0 : payout,
        profit: isSessionGame ? 0 : profit,
        game_data: gameResult,
        completed_at: isSessionGame ? null : new Date().toISOString(),
      })
      .select().single();

    if (sessError) throw new Error(sessError.message);

    // Credit winnings for instant games
    if (!isSessionGame && payout > 0) {
      await supabase.rpc("update_casino_balance", {
        p_user_id: userId, p_amount: payout, p_type: "win",
        p_reference_id: session.id, p_description: `${game_type} win @ ${multiplier}x`,
      });
    }

    // Big win notification (>= 10x or >= $100 payout)
    if (payout > 0 && (multiplier >= 10 || payout >= 100)) {
      try {
        const { data: u } = await supabase.auth.admin.getUserById(userId);
        const email = u?.user?.email;
        if (email) {
          fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-event`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
            },
            body: JSON.stringify({
              user_id: userId,
              email,
              event: "big_win",
              data: {
                game: game_type,
                bet: bet_amount,
                multiplier,
                amount: payout,
                currency: "USDT",
              },
            }),
          }).catch((e) => console.error("notify-event big_win failed", e));
        }
      } catch (e) { console.error("big_win lookup failed", e); }
    }

    // Nonce was already atomically reserved via reserve_fair_seed_nonce above

    const safeResult = game_type === "mines"
      ? { session_id: session.id, mine_count: gameResult.mine_count, server_seed_hash: activeSeed.server_seed_hash }
      : game_type === "hilo"
        ? { session_id: session.id, result: { starting_card: gameResult.starting_card }, server_seed_hash: activeSeed.server_seed_hash }
        : { session_id: session.id, result: gameResult, multiplier, payout, profit, is_win: isWin, server_seed_hash: activeSeed.server_seed_hash };

    return new Response(JSON.stringify({ success: true, ...safeResult, jackpot_win: jackpotWin }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    const status = error.message?.includes("Unauthorized") ? 401 : 400;
    return new Response(JSON.stringify({ success: false, error: error.message }), {
      status, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
