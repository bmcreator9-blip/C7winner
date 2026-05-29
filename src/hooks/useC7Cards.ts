import { useCallback, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { C7Color, C7PublicState } from "@/lib/cards/types";

interface StartResult {
  game_id: string;
  server_seed_hashed: string;
  client_seed: string;
  public_state: C7PublicState;
}

interface MoveResult {
  public_state: C7PublicState;
  settled: boolean;
  payout?: number;
  server_seed?: string;
}

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>("c7cards", { body });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Empty response");
  // Edge function returns { error } in body on RPC failures
  if (typeof data === "object" && data !== null && "error" in (data as any)) {
    throw new Error(String((data as any).error));
  }
  return data;
}

export interface UseC7Cards {
  gameId: string | null;
  state: C7PublicState | null;
  loading: boolean;
  error: string | null;
  serverSeedHashed: string | null;
  serverSeed: string | null;
  payout: number | null;
  settled: boolean;
  start: (betAmount: number) => Promise<void>;
  play: (handIndex: number, chosenColor?: Exclude<C7Color, "w">) => Promise<void>;
  draw: () => Promise<void>;
  endTurn: () => Promise<void>;
  abandon: () => Promise<void>;
  reset: () => void;
}

export function useC7Cards(): UseC7Cards {
  const [gameId, setGameId] = useState<string | null>(null);
  const [state, setState] = useState<C7PublicState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverSeedHashed, setSeedHash] = useState<string | null>(null);
  const [serverSeed, setSeed] = useState<string | null>(null);
  const [payout, setPayout] = useState<number | null>(null);
  const [settled, setSettled] = useState(false);

  const start = useCallback(async (betAmount: number) => {
    setLoading(true); setError(null);
    try {
      const idem = `c7c-${crypto.randomUUID()}`;
      const clientSeed = crypto.randomUUID();
      const res = await invoke<StartResult>({
        action: "start",
        bet_amount: betAmount,
        client_seed: clientSeed,
        idempotency_key: idem,
      });
      setGameId(res.game_id);
      setState(res.public_state);
      setSeedHash(res.server_seed_hashed);
      setSeed(null);
      setPayout(null);
      setSettled(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Failed to start"); }
    finally { setLoading(false); }
  }, []);

  const sendMove = useCallback(async (body: Record<string, unknown>) => {
    if (!gameId) return;
    setLoading(true); setError(null);
    try {
      const res = await invoke<MoveResult>({ ...body, game_id: gameId });
      setState(res.public_state);
      if (res.settled) {
        setSettled(true);
        setPayout(res.payout ?? 0);
        setSeed(res.server_seed ?? null);
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Move failed"); }
    finally { setLoading(false); }
  }, [gameId]);

  return {
    gameId, state, loading, error,
    serverSeedHashed, serverSeed, payout, settled,
    start,
    play: (handIndex, chosenColor) => sendMove({ action: "play", hand_index: handIndex, chosen_color: chosenColor }),
    draw: () => sendMove({ action: "draw" }),
    endTurn: () => sendMove({ action: "end-turn" }),
    abandon: () => sendMove({ action: "abandon" }),
    reset: () => {
      setGameId(null); setState(null); setSeedHash(null);
      setSeed(null); setPayout(null); setSettled(false); setError(null);
    },
  };
}
