// C7 Cards — server-authoritative UNO-style engine.
// Actions: start | play | draw | end-turn
// All deck/shuffle/move-validation/bot-play logic lives here.

import { userClient, corsHeaders, statusFromError, json } from "../_shared/rpc-helpers.ts";

// ── Card model ────────────────────────────────────────────────────────────────
type Color = "r" | "b" | "g" | "y" | "w"; // w = wild
type Value =
  | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
  | "skip" | "rev" | "d2" | "wild" | "wd4";

interface Card { c: Color; v: Value; chosen?: Exclude<Color, "w"> }

interface GameState {
  deck: Card[];
  discard: Card[];           // top is last element
  hands: Card[][];           // length 4; seat 0 is human
  turn: number;              // 0..3
  direction: 1 | -1;
  pendingDraw: number;       // accumulated +2/+4 to draw
  activeColor: Exclude<Color, "w">; // current color (resolves wilds)
  mustChooseColor: boolean;  // human just played a wild
  log: string[];             // last few events for UI
  finished: boolean;
  winner?: number;
}

const COLORS: Exclude<Color, "w">[] = ["r", "b", "g", "y"];

function buildDeck(): Card[] {
  const deck: Card[] = [];
  for (const c of COLORS) {
    deck.push({ c, v: "0" });
    for (let n = 1; n <= 9; n++) {
      deck.push({ c, v: String(n) as Value });
      deck.push({ c, v: String(n) as Value });
    }
    for (const a of ["skip", "rev", "d2"] as Value[]) {
      deck.push({ c, v: a });
      deck.push({ c, v: a });
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ c: "w", v: "wild" });
    deck.push({ c: "w", v: "wd4" });
  }
  return deck;
}

// HMAC-SHA256 provably-fair shuffle
async function hmacSha256(key: string, msg: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
  return new Uint8Array(sig);
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Deterministic Fisher-Yates using HMAC bytes as randomness
async function shuffleDeck(deck: Card[], serverSeed: string, clientSeed: string): Promise<Card[]> {
  const out = deck.slice();
  let bytes = new Uint8Array(0);
  let cursor = 0;
  let round = 0;
  async function nextByte(): Promise<number> {
    if (cursor >= bytes.length) {
      bytes = await hmacSha256(serverSeed, `${clientSeed}:${round++}`);
      cursor = 0;
    }
    return bytes[cursor++];
  }
  for (let i = out.length - 1; i > 0; i--) {
    // Get a uniform-ish int in [0..i] using rejection sampling on a 16-bit window
    let r: number;
    const upper = i + 1;
    const maxAccept = Math.floor(65536 / upper) * upper;
    do {
      const b1 = await nextByte();
      const b2 = await nextByte();
      r = (b1 << 8) | b2;
    } while (r >= maxAccept);
    const j = r % upper;
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function isPlayable(card: Card, top: Card, activeColor: Exclude<Color, "w">, pendingDraw: number): boolean {
  // While a draw stack is active, you can only stack matching draw cards.
  if (pendingDraw > 0) {
    if (top.v === "d2" && card.v === "d2") return true;
    if (top.v === "wd4" && card.v === "wd4") return true;
    return false;
  }
  if (card.c === "w") return true;
  if (card.c === activeColor) return true;
  if (card.v === top.v) return true;
  return false;
}

function topCard(state: GameState): Card { return state.discard[state.discard.length - 1]; }

function drawFromDeck(state: GameState, n: number): Card[] {
  const drawn: Card[] = [];
  for (let i = 0; i < n; i++) {
    if (state.deck.length === 0) {
      // Reshuffle discard (keep top) into deck
      if (state.discard.length <= 1) break;
      const top = state.discard.pop()!;
      // Strip chosen color from wilds when recycled
      for (const c of state.discard) { if (c.c === "w") delete c.chosen; }
      state.deck = state.discard;
      state.discard = [top];
      // Mini-shuffle by rotation (no fresh randomness mid-game — acceptable for v1)
      state.deck.reverse();
    }
    const c = state.deck.shift();
    if (!c) break;
    drawn.push(c);
  }
  return drawn;
}

function advanceTurn(state: GameState, skip = 0) {
  const step = (1 + skip) * state.direction;
  state.turn = ((state.turn + step) % 4 + 4) % 4;
}

function applyCardEffect(state: GameState, card: Card) {
  let skip = 0;
  if (card.v === "skip") skip = 1;
  else if (card.v === "rev") { state.direction = (state.direction === 1 ? -1 : 1) as 1 | -1; if (false) { /* in 2-player it would skip — irrelevant w/4 */ } }
  else if (card.v === "d2") state.pendingDraw += 2;
  else if (card.v === "wd4") state.pendingDraw += 4;
  state.activeColor = (card.c === "w" ? (card.chosen ?? "r") : card.c) as Exclude<Color, "w">;
  advanceTurn(state, skip);
}

// Bot picks a legal move; prefers matching color, then matching value, wilds last.
function botChooseCard(hand: Card[], top: Card, color: Exclude<Color, "w">, pendingDraw: number): number {
  const legal: { idx: number; score: number }[] = [];
  for (let i = 0; i < hand.length; i++) {
    if (!isPlayable(hand[i], top, color, pendingDraw)) continue;
    let score = 0;
    if (hand[i].c === color) score += 3;
    if (hand[i].v === top.v) score += 2;
    if (hand[i].c === "w") score -= 2; // save wilds
    if (hand[i].v === "wd4") score -= 1;
    legal.push({ idx: i, score });
  }
  if (legal.length === 0) return -1;
  legal.sort((a, b) => b.score - a.score);
  return legal[0].idx;
}

function botChooseColor(hand: Card[]): Exclude<Color, "w"> {
  const tally: Record<string, number> = { r: 0, b: 0, g: 0, y: 0 };
  for (const c of hand) if (c.c !== "w") tally[c.c]++;
  return (Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "r") as Exclude<Color, "w">;
}

// Run bot turns until it's the human's turn again (or game ends).
function runBotTurns(state: GameState) {
  let guard = 0;
  while (!state.finished && state.turn !== 0 && guard < 40) {
    guard++;
    const seat = state.turn;
    const hand = state.hands[seat];
    const top = topCard(state);

    // Resolve pending draw if bot can't stack
    if (state.pendingDraw > 0) {
      const idx = botChooseCard(hand, top, state.activeColor, state.pendingDraw);
      if (idx === -1) {
        const drawn = drawFromDeck(state, state.pendingDraw);
        hand.push(...drawn);
        state.log.push(`Bot ${seat} drew ${drawn.length}`);
        state.pendingDraw = 0;
        advanceTurn(state);
        continue;
      } else {
        const card = hand.splice(idx, 1)[0];
        if (card.c === "w") card.chosen = botChooseColor(hand);
        state.discard.push(card);
        applyCardEffect(state, card);
        state.log.push(`Bot ${seat} stacked ${card.v}`);
        if (hand.length === 0) { state.finished = true; state.winner = seat; return; }
        continue;
      }
    }

    const idx = botChooseCard(hand, top, state.activeColor, 0);
    if (idx === -1) {
      // Draw one. If playable, play it.
      const drawn = drawFromDeck(state, 1);
      if (drawn.length) {
        hand.push(drawn[0]);
        if (isPlayable(drawn[0], top, state.activeColor, 0)) {
          const card = hand.pop()!;
          if (card.c === "w") card.chosen = botChooseColor(hand);
          state.discard.push(card);
          applyCardEffect(state, card);
          state.log.push(`Bot ${seat} drew & played ${card.v}`);
          if (hand.length === 0) { state.finished = true; state.winner = seat; return; }
          continue;
        }
        state.log.push(`Bot ${seat} drew`);
      }
      advanceTurn(state);
      continue;
    }

    const card = hand.splice(idx, 1)[0];
    if (card.c === "w") card.chosen = botChooseColor(hand);
    state.discard.push(card);
    applyCardEffect(state, card);
    state.log.push(`Bot ${seat} played ${card.v}`);
    if (hand.length === 0) { state.finished = true; state.winner = seat; return; }
  }
  if (state.log.length > 12) state.log = state.log.slice(-12);
}

function publicState(state: GameState) {
  // Hide bots' hands; expose only counts.
  return {
    discardTop: topCard(state),
    deckSize: state.deck.length,
    discardSize: state.discard.length,
    hands: state.hands.map((h, i) => i === 0 ? h : h.length),
    turn: state.turn,
    direction: state.direction,
    pendingDraw: state.pendingDraw,
    activeColor: state.activeColor,
    mustChooseColor: state.mustChooseColor,
    log: state.log,
    finished: state.finished,
    winner: state.winner,
  };
}

// ── Handler ───────────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabase = userClient(req);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return json({ error: "UNAUTHORIZED" }, 401);

    const body = await req.json();
    const action = String(body?.action ?? "");

    if (action === "start") {
      const bet = Number(body?.bet_amount);
      const clientSeed = String(body?.client_seed ?? crypto.randomUUID());
      const idem = String(body?.idempotency_key ?? "");
      if (!Number.isFinite(bet) || bet <= 0) return json({ error: "INVALID_BET_AMOUNT" }, 400);
      if (idem.length < 8) return json({ error: "REQUIRED_IDEMPOTENCY_KEY" }, 400);

      const serverSeed = crypto.randomUUID() + crypto.randomUUID();
      const serverSeedHashed = await sha256Hex(serverSeed);

      const fresh = await shuffleDeck(buildDeck(), serverSeed, clientSeed);
      const hands: Card[][] = [[], [], [], []];
      for (let r = 0; r < 7; r++) for (let s = 0; s < 4; s++) hands[s].push(fresh.shift()!);
      // First non-wild as starter
      let starter: Card | undefined;
      while (fresh.length) {
        const c = fresh.shift()!;
        if (c.c !== "w") { starter = c; break; }
        fresh.push(c); // recycle to bottom
      }
      if (!starter) starter = { c: "r", v: "0" };

      const state: GameState = {
        deck: fresh,
        discard: [starter],
        hands,
        turn: 0,
        direction: 1,
        pendingDraw: 0,
        activeColor: (starter.c === "w" ? "r" : starter.c) as Exclude<Color, "w">,
        mustChooseColor: false,
        log: [`Game start — bet ${bet}`],
        finished: false,
      };

      const { data, error } = await supabase.rpc("rpc_c7cards_start", {
        p_bet_amount: bet,
        p_state: state as any,
        p_server_seed: serverSeed,
        p_server_seed_hashed: serverSeedHashed,
        p_client_seed: clientSeed,
        p_idempotency_key: idem,
      });
      if (error) return json({ error: error.message }, statusFromError(error.message));

      return json({
        game_id: (data as any).game_id,
        server_seed_hashed: serverSeedHashed,
        client_seed: clientSeed,
        public_state: publicState(state),
      });
    }

    // Common: load game (RLS ensures ownership)
    const gameId = String(body?.game_id ?? "");
    if (!gameId) return json({ error: "REQUIRED_game_id" }, 400);
    const { data: row, error: loadErr } = await supabase
      .from("c7_cards_games")
      .select("id,user_id,bet_amount,status,state,nonce,client_seed")
      .eq("id", gameId).maybeSingle();
    if (loadErr) return json({ error: loadErr.message }, 500);
    if (!row) return json({ error: "NOT_FOUND" }, 404);
    if (row.status !== "active") return json({ error: "GAME_NOT_ACTIVE" }, 400);

    const state = row.state as GameState;

    async function persistAndMaybeSettle() {
      if (state.finished) {
        const payout = state.winner === 0 ? Number(row.bet_amount) * 3.5 : 0;
        const { data: settleRes, error: settleErr } = await supabase.rpc("rpc_c7cards_settle", {
          p_game_id: gameId,
          p_winner_seat: state.winner ?? 0,
          p_final_state: state as any,
          p_payout: payout,
        });
        if (settleErr) return json({ error: settleErr.message }, statusFromError(settleErr.message));
        return json({
          public_state: publicState(state),
          settled: true,
          payout,
          server_seed: (settleRes as any).server_seed,
        });
      }
      const { error: upErr } = await supabase.rpc("rpc_c7cards_update", {
        p_game_id: gameId,
        p_expected_nonce: row.nonce,
        p_new_state: state as any,
      });
      if (upErr) return json({ error: upErr.message }, statusFromError(upErr.message));
      return json({ public_state: publicState(state), settled: false });
    }

    if (action === "play") {
      if (state.turn !== 0) return json({ error: "NOT_YOUR_TURN" }, 400);
      const handIdx = Number(body?.hand_index);
      const chosenColor = body?.chosen_color as Exclude<Color, "w"> | undefined;
      const hand = state.hands[0];
      const card = hand[handIdx];
      if (!card) return json({ error: "INVALID_CARD_INDEX" }, 400);
      const top = topCard(state);
      if (!isPlayable(card, top, state.activeColor, state.pendingDraw)) {
        return json({ error: "ILLEGAL_MOVE" }, 400);
      }
      if (card.c === "w") {
        if (!chosenColor || !["r","b","g","y"].includes(chosenColor)) {
          return json({ error: "REQUIRED_chosen_color" }, 400);
        }
        card.chosen = chosenColor;
      }
      hand.splice(handIdx, 1);
      state.discard.push(card);
      applyCardEffect(state, card);
      if (hand.length === 0) { state.finished = true; state.winner = 0; state.log.push("You won!"); }
      else runBotTurns(state);
      return await persistAndMaybeSettle();
    }

    if (action === "draw") {
      if (state.turn !== 0) return json({ error: "NOT_YOUR_TURN" }, 400);
      const top = topCard(state);
      if (state.pendingDraw > 0) {
        const drawn = drawFromDeck(state, state.pendingDraw);
        state.hands[0].push(...drawn);
        state.log.push(`You drew ${drawn.length}`);
        state.pendingDraw = 0;
        advanceTurn(state);
        runBotTurns(state);
        return await persistAndMaybeSettle();
      }
      const drawn = drawFromDeck(state, 1);
      if (drawn.length === 0) { advanceTurn(state); runBotTurns(state); return await persistAndMaybeSettle(); }
      state.hands[0].push(drawn[0]);
      state.log.push("You drew 1");
      // Player can choose to keep or play; for v1 simplicity, end turn after draw.
      if (!isPlayable(drawn[0], top, state.activeColor, 0)) {
        advanceTurn(state);
        runBotTurns(state);
      }
      return await persistAndMaybeSettle();
    }

    if (action === "end-turn") {
      if (state.turn !== 0) return json({ error: "NOT_YOUR_TURN" }, 400);
      advanceTurn(state);
      runBotTurns(state);
      return await persistAndMaybeSettle();
    }

    if (action === "abandon") {
      state.finished = true;
      state.winner = 1; // bot wins
      state.log.push("You abandoned");
      return await persistAndMaybeSettle();
    }

    return json({ error: "UNKNOWN_ACTION" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "unknown" }, 500);
  }
});
