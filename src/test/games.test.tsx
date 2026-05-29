import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mockPlaceBet = vi.fn();
const mockFetchBalance = vi.fn();

vi.mock("@/hooks/useCasinoGame", () => ({
  useCasinoGame: () => ({
    placeBet: mockPlaceBet,
    revealTile: vi.fn(),
    minesCashout: vi.fn(),
    fetchBalance: mockFetchBalance,
    balance: 100,
    loading: false,
    jackpotWin: null,
    clearJackpotWin: vi.fn(),
    depositToCasino: vi.fn(),
    withdrawFromCasino: vi.fn(),
    rotateSeed: vi.fn(),
    cryptoWithdraw: vi.fn(),
  }),
  setGlobalJackpotTrigger: vi.fn(),
}));

vi.mock("@/hooks/useCasinoConfig", () => ({
  useCasinoConfig: () => ({
    config: {
      game_enabled_mines: true, game_enabled_crash: true, game_enabled_dice: true,
      game_enabled_plinko: true, game_enabled_hilo: true, game_enabled_coinflip: true,
      game_enabled_keno: true, game_enabled_limbo: true, game_enabled_wheel: true,
      min_bet: 0.1, max_bet: 1000, maintenance_mode: false,
    },
    loading: false,
  }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: "u1" } } } }),
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "u1" } } }),
      onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: null }),
    }),
    rpc: vi.fn().mockResolvedValue({ data: [] }),
    functions: { invoke: vi.fn() },
  },
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/sounds", () => ({
  playBetPlaced: vi.fn(), playRevealSafe: vi.fn(), playRevealBomb: vi.fn(),
  playCashout: vi.fn(), playWin: vi.fn(),
}));

import MinesGame from "@/components/casino/MinesGame";

function renderMines() {
  return render(<MemoryRouter><MinesGame /></MemoryRouter>);
}

describe("GAMES - Mines", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders a 5x5 grid with 25 tile buttons", () => {
    renderMines();
    // Mines3DGrid renders 25 buttons inside .grid-cols-5 (always mounted)
    const grid = document.querySelector(".grid.grid-cols-5") as HTMLElement;
    expect(grid).not.toBeNull();
    expect(grid.querySelectorAll("button").length).toBe(25);
  });

  it("renders Mines game header", () => {
    renderMines();
    expect(screen.getByText("Mines")).toBeInTheDocument();
  });

  it("has bet amount input", () => {
    renderMines();
    expect(screen.getByDisplayValue("1")).toBeInTheDocument();
  });

  it("has start game button with bet amount", () => {
    renderMines();
    // Button text is "Start Game — 1 USDT"
    const btn = screen.getByRole("button", { name: /Start Game/i });
    expect(btn).toBeInTheDocument();
  });

  it("calls placeBet on Start Game click", async () => {
    mockPlaceBet.mockResolvedValue({ success: true, session_id: "s1" });
    renderMines();
    fireEvent.click(screen.getByRole("button", { name: /Start Game/i }));
    await waitFor(() => {
      expect(mockPlaceBet).toHaveBeenCalledWith("mines", 1, expect.objectContaining({ mine_count: 3 }));
    });
  });

  it("calls fetchBalance on mount", () => {
    renderMines();
    expect(mockFetchBalance).toHaveBeenCalled();
  });
});

describe("GAMES - Config Integration", () => {
  it("useCasinoConfig fetches via RPC not direct table", async () => {
    const fs = await import("fs");
    const code = fs.readFileSync("src/hooks/useCasinoConfig.ts", "utf-8");
    expect(code).toContain('rpc("get_public_casino_config")');
    expect(code).not.toContain('.from("admin_casino_config")');
  });
});
