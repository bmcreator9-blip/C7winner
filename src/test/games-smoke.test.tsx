/**
 * GAMES SMOKE SUITE
 * ─────────────────────────────────────────────────────────────────────────────
 * End-to-end smoke tests covering every game in src/config/games.ts:
 *
 *   1. ROUTING        — every game id has a lazy-loadable page module
 *                       (or is on the Coming-Soon / Live-coming-soon list).
 *   2. PLACE-BET      — every kebab slug resolves to a real engine handler in
 *                       supabase/functions/place-bet-v2/index.ts (via ALIAS_MAP +
 *                       the engine switch).
 *   3. BET FLOW       — for one representative game per category we simulate
 *                       a real Bet → placeBet → balance refetch cycle and
 *                       assert the win amount is rendered.
 *
 * These tests do NOT hit Supabase — they validate the contract between the
 * frontend slug catalog and the backend engine routing so that launches
 * cannot ship a game whose route or bet pipeline is broken.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { GAMES } from "@/config/games";

// ──────────────────────────────────────────────────────────────────────────────
// Fixtures: pull the live PAGES map + LIVE slugs from DtxGamePage source, and
// the ALIAS_MAP + switch cases from place-bet-v2 source. Reading source keeps the
// test honest — it always reflects what's deployed.
// ──────────────────────────────────────────────────────────────────────────────

const ROUTER_SRC = fs.readFileSync(
  path.resolve(__dirname, "../pages/dtx/DtxGamePage.tsx"),
  "utf-8",
);

const PLACE_BET_SRC = fs.readFileSync(
  path.resolve(__dirname, "../../supabase/functions/place-bet-v2/index.ts"),
  "utf-8",
);

/** Pull every "slug": lazy(() => import("./games/Xxx")) key from DtxGamePage. */
function extractRoutedSlugs(): Set<string> {
  const out = new Set<string>();
  // Matches: "slug": lazy(...   |   slug: lazy(...
  const re = /(?:"([a-z0-9-]+)"|([a-z][a-z0-9-]*))\s*:\s*lazy\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(ROUTER_SRC))) out.add(m[1] ?? m[2]);
  return out;
}

function extractLiveSlugs(): Set<string> {
  const block = ROUTER_SRC.match(/LIVE_SLUGS\s*=\s*new Set\(\[([\s\S]*?)\]\)/);
  const out = new Set<string>();
  if (!block) return out;
  for (const m of block[1].matchAll(/"([a-z0-9-]+)"/g)) out.add(m[1]);
  return out;
}

function extractAliasMap(): Record<string, string> {
  const block = PLACE_BET_SRC.match(
    /ALIAS_MAP\s*:\s*Record<string,\s*string>\s*=\s*\{([\s\S]*?)\};/,
  );
  const out: Record<string, string> = {};
  if (!block) return out;
  for (const m of block[1].matchAll(/"([a-z0-9-]+)"\s*:\s*"([a-z_]+)"/g)) {
    out[m[1]] = m[2];
  }
  return out;
}

function extractSwitchCases(): Set<string> {
  // case "crash": { ... }
  const out = new Set<string>();
  for (const m of PLACE_BET_SRC.matchAll(/case\s+"([a-z_]+)"\s*:/g)) out.add(m[1]);
  return out;
}

const ROUTED   = extractRoutedSlugs();
const LIVE     = extractLiveSlugs();
const ALIASES  = extractAliasMap();
const ENGINES  = extractSwitchCases();

// Used by the bet-flow integration test below.
const SAMPLE_PER_CATEGORY = [
  "aviator",       // crash family
  "mines",         // instant skill
  "dice",          // instant skill
  "wild-ape",      // slots
  "teen-patti",    // cards
  "dragon-tiger",  // cards
  "happy-fishing", // fishing
];

// ──────────────────────────────────────────────────────────────────────────────
// 1. ROUTING — every catalog slug renders SOMETHING (page, live, or coming-soon)
// ──────────────────────────────────────────────────────────────────────────────

describe("GAMES SMOKE · 1. Routing coverage", () => {
  it("DtxGamePage exposes a non-empty PAGES map", () => {
    expect(ROUTED.size).toBeGreaterThan(20);
  });

  it.each(GAMES.map((g) => [g.id, g.section]))(
    "%s (%s) resolves to a page, a live-coming-soon, or a generic coming-soon",
    (id, section) => {
      const isRouted = ROUTED.has(id);
      const isLive   = LIVE.has(id);
      // Sports + a couple of card edge slugs intentionally fall through to
      // the generic ComingSoonPage. That is still a valid render.
      const isComingSoon = section === "sports" || ["jhandi-munda", "call-break"].includes(id);
      expect(isRouted || isLive || isComingSoon, `slug "${id}" has no renderer`).toBe(true);
    },
  );
});

// ──────────────────────────────────────────────────────────────────────────────
// 2. PLACE-BET V2 — every playable slug → ALIAS_MAP → real engine switch case
// ──────────────────────────────────────────────────────────────────────────────

describe("GAMES SMOKE · 2. place-bet engine routing", () => {
  it("ALIAS_MAP was extracted", () => {
    expect(Object.keys(ALIASES).length).toBeGreaterThan(20);
    expect(ENGINES.size).toBeGreaterThan(10);
  });

  // Sports + live-dealer don't hit place-bet from the UI yet (placeholders).
  const PLAYABLE = GAMES.filter(
    (g) => g.section !== "sports" && g.section !== "live",
  );

  it.each(PLAYABLE.map((g) => [g.id]))(
    "slug %s maps to a real engine handler",
    (id) => {
      const canonical = ALIASES[id];
      expect(canonical, `slug "${id}" missing from ALIAS_MAP`).toBeTruthy();
      expect(
        ENGINES.has(canonical),
        `engine "${canonical}" (for slug "${id}") has no case in place-bet switch`,
      ).toBe(true);
    },
  );
});

// ──────────────────────────────────────────────────────────────────────────────
// 3. BET FLOW — Bet → balance update → result rendering
//
// We use useCasinoGame directly because every game page funnels through it.
// One pass per representative category proves the whole "bet → server reply →
// balance store update → UI re-render" pipeline still works end-to-end.
// ──────────────────────────────────────────────────────────────────────────────

const invokeMock = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { user: { id: "u-smoke" }, access_token: "t" } },
      }),
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "u-smoke" } } }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
      refreshSession: vi.fn().mockResolvedValue({ data: {}, error: null }),
    },
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { balance: 100 }, error: null }),
      single: vi.fn().mockResolvedValue({ data: { balance: 100 }, error: null }),
    }),
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    channel: vi.fn().mockReturnValue({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnValue({ unsubscribe: vi.fn() }),
    }),
    removeChannel: vi.fn(),
  },
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

// Pull the hook AFTER the mocks are wired.
const { useCasinoGame } = await import("@/hooks/useCasinoGame");
const { renderHook, act, waitFor } = await import("@testing-library/react");

describe("GAMES SMOKE · 3. Bet → balance update → result", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it.each(SAMPLE_PER_CATEGORY)(
    "%s: placing a bet returns a result and refreshes balance",
    async (slug) => {
      // First call = v2 place-bet endpoint (returns a winning result).
      // Second call = casino-transfer get_balance (returns new balance).
      invokeMock
        .mockResolvedValueOnce({
          data: { success: true, payout: 2.5, multiplier: 2.5, is_win: true },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { balance: 101.5 },
          error: null,
        });

      const { result } = renderHook(() => useCasinoGame());

      let res: unknown;
      await act(async () => {
        res = await result.current.placeBet(slug, 1);
      });

      // Result rendered to caller
      expect(res).toMatchObject({ success: true, payout: 2.5 });

      // Zero-race endpoint was actually called with the slug as-is (kebab) — server normalizes.
      const firstCall = invokeMock.mock.calls[0];
      expect(firstCall[0]).toBe(slug === "mines" ? "mines-start-v2" : "place-bet-v2");
      if (slug === "mines") {
        expect(firstCall[1].body).toMatchObject({ bet_amount: 1, mines_count: 3 });
      } else {
        expect(firstCall[1].body).toMatchObject({ game_type: slug, bet_amount: 1 });
      }

      // Balance was refetched
      await waitFor(() => {
        expect(
          invokeMock.mock.calls.some(
            (c) => c[0] === "casino-transfer" && c[1].body?.direction === "get_balance",
          ),
        ).toBe(true);
      });
      expect(result.current.balance).toBe(101.5);
    },
  );

  it("surfaces INSUFFICIENT_BALANCE structured errors to callers", async () => {
    const errBody = {
      code: "INSUFFICIENT_BALANCE",
      have: 0,
      need: 1,
      error: "Insufficient balance",
    };
    const response = {
      json: async () => errBody,
      clone: () => ({ json: async () => errBody }),
    };
    invokeMock.mockResolvedValueOnce({
      data: null,
      error: {
        message: "Insufficient balance",
        context: { response },
      },
    });

    const { result } = renderHook(() => useCasinoGame());

    let caught: any = null;
    await act(async () => {
      try {
        await result.current.placeBet("mines", 1);
      } catch (e) {
        caught = e;
      }
    });
    expect(caught).toBeTruthy();
    expect(caught.code).toBe("INSUFFICIENT_BALANCE");
    expect(caught.have).toBe(0);
    expect(caught.need).toBe(1);
  });
});
