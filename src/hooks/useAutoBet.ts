import { useState, useRef, useCallback } from "react";
import { toast } from "sonner";

export interface AutoBetConfig {
  enabled: boolean;
  maxBets: number;
  stopOnWin: number;    // stop if single win profit >= this (0 = disabled)
  stopOnLoss: number;   // stop if cumulative loss >= this (0 = disabled)
  onWinAction: "reset" | "increase" | "none";
  onLossAction: "reset" | "increase" | "none";
  increasePercent: number;
}

export interface AutoBetState {
  running: boolean;
  betCount: number;
  totalProfit: number;
  wins: number;
  losses: number;
}

const DEFAULT_CONFIG: AutoBetConfig = {
  enabled: false,
  maxBets: 10,
  stopOnWin: 0,
  stopOnLoss: 0,
  onWinAction: "none",
  onLossAction: "none",
  increasePercent: 50,
};

export function useAutoBet(baseBetAmount: string, setBetAmount: (v: string) => void) {
  const [config, setConfig] = useState<AutoBetConfig>(DEFAULT_CONFIG);
  const [state, setState] = useState<AutoBetState>({
    running: false,
    betCount: 0,
    totalProfit: 0,
    wins: 0,
    losses: 0,
  });
  const stateRef = useRef(state);
  const configRef = useRef(config);
  const baseBetRef = useRef(parseFloat(baseBetAmount));
  const stopRef = useRef(false);

  stateRef.current = state;
  configRef.current = config;

  const start = useCallback(() => {
    baseBetRef.current = parseFloat(baseBetAmount);
    stopRef.current = false;
    setState({ running: true, betCount: 0, totalProfit: 0, wins: 0, losses: 0 });
  }, [baseBetAmount]);

  const stop = useCallback(() => {
    stopRef.current = true;
    setState((s) => ({ ...s, running: false }));
    toast.info(`Auto-bet stopped — ${stateRef.current.betCount} bets, ${stateRef.current.totalProfit >= 0 ? "+" : ""}${stateRef.current.totalProfit.toFixed(2)} USDT`);
  }, []);

  /** Call after each bet resolves. Returns true if should continue, false to stop. */
  const onResult = useCallback((isWin: boolean, profit: number): boolean => {
    if (stopRef.current) return false;

    const cfg = configRef.current;
    const newState: AutoBetState = {
      running: true,
      betCount: stateRef.current.betCount + 1,
      totalProfit: stateRef.current.totalProfit + profit,
      wins: stateRef.current.wins + (isWin ? 1 : 0),
      losses: stateRef.current.losses + (isWin ? 0 : 1),
    };
    setState(newState);
    stateRef.current = newState;

    // Check stop conditions
    if (cfg.maxBets > 0 && newState.betCount >= cfg.maxBets) {
      stop();
      return false;
    }
    if (cfg.stopOnWin > 0 && isWin && profit >= cfg.stopOnWin) {
      toast.success(`Auto-bet: Stop on win triggered (+${profit.toFixed(2)} USDT)`);
      setState((s) => ({ ...s, running: false }));
      return false;
    }
    if (cfg.stopOnLoss > 0 && newState.totalProfit <= -cfg.stopOnLoss) {
      toast.error(`Auto-bet: Stop on loss triggered (${newState.totalProfit.toFixed(2)} USDT)`);
      setState((s) => ({ ...s, running: false }));
      return false;
    }

    // Adjust bet amount
    if (isWin && cfg.onWinAction === "reset") {
      setBetAmount(baseBetRef.current.toFixed(2));
    } else if (isWin && cfg.onWinAction === "increase") {
      const newBet = parseFloat(baseBetAmount) * (1 + cfg.increasePercent / 100);
      setBetAmount(newBet.toFixed(2));
    } else if (!isWin && cfg.onLossAction === "reset") {
      setBetAmount(baseBetRef.current.toFixed(2));
    } else if (!isWin && cfg.onLossAction === "increase") {
      const newBet = parseFloat(baseBetAmount) * (1 + cfg.increasePercent / 100);
      setBetAmount(newBet.toFixed(2));
    }

    return true;
  }, [baseBetAmount, setBetAmount, stop]);

  return { config, setConfig, state, start, stop, onResult };
}
