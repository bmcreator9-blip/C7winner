import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ChevronDown, ChevronUp, Bot, Square } from "lucide-react";
import type { AutoBetConfig, AutoBetState } from "@/hooks/useAutoBet";

interface AutoBetPanelProps {
  config: AutoBetConfig;
  setConfig: (c: AutoBetConfig) => void;
  state: AutoBetState;
  onStart: () => void;
  onStop: () => void;
  disabled?: boolean;
}

export default function AutoBetPanel({ config, setConfig, state, onStart, onStop, disabled }: AutoBetPanelProps) {
  const [expanded, setExpanded] = useState(false);

  const update = (patch: Partial<AutoBetConfig>) => setConfig({ ...config, ...patch });

  return (
    <div className="casino-glass rounded-xl overflow-hidden border border-casino-border">
      {/* Header */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-[hsl(var(--casino-surface)/0.5)] transition-colors"
      >
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 casino-neon-text" />
          <span className="text-sm font-semibold text-white">Auto Bet</span>
          {state.running && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[hsl(var(--casino-neon)/0.15)] casino-neon-text animate-pulse">
              {state.betCount} bets
            </span>
          )}
        </div>
        {expanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
      </button>

      {expanded && (
        <div className="px-4 pb-4 space-y-3 border-t border-casino-border">
          {/* Max bets */}
          <div className="pt-3 space-y-1">
            <label className="text-[11px] text-muted-foreground font-medium">Number of Bets</label>
            <Input
              type="number"
              value={config.maxBets}
              onChange={(e) => update({ maxBets: parseInt(e.target.value) || 0 })}
              min={1}
              max={1000}
              className="h-8 bg-casino-surface border-casino-border text-white text-sm"
              disabled={state.running}
            />
          </div>

          {/* Stop on win */}
          <div className="space-y-1">
            <label className="text-[11px] text-muted-foreground font-medium">Stop on Win (USDT profit ≥)</label>
            <Input
              type="number"
              value={config.stopOnWin || ""}
              onChange={(e) => update({ stopOnWin: parseFloat(e.target.value) || 0 })}
              placeholder="0 = disabled"
              min={0}
              step={0.1}
              className="h-8 bg-casino-surface border-casino-border text-white text-sm"
              disabled={state.running}
            />
          </div>

          {/* Stop on loss */}
          <div className="space-y-1">
            <label className="text-[11px] text-muted-foreground font-medium">Stop on Loss (cumulative loss ≥)</label>
            <Input
              type="number"
              value={config.stopOnLoss || ""}
              onChange={(e) => update({ stopOnLoss: parseFloat(e.target.value) || 0 })}
              placeholder="0 = disabled"
              min={0}
              step={0.1}
              className="h-8 bg-casino-surface border-casino-border text-white text-sm"
              disabled={state.running}
            />
          </div>

          {/* On Win action */}
          <div className="space-y-1">
            <label className="text-[11px] text-muted-foreground font-medium">On Win</label>
            <div className="flex gap-1.5">
              {(["none", "reset", "increase"] as const).map((action) => (
                <button
                  key={action}
                  onClick={() => update({ onWinAction: action })}
                  disabled={state.running}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold transition-all ${
                    config.onWinAction === action
                      ? "casino-neon-gradient text-black"
                      : "bg-casino-surface text-[hsl(0,0%,55%)] border border-casino-border"
                  }`}
                >
                  {action === "none" ? "Keep" : action === "reset" ? "Reset" : `+${config.increasePercent}%`}
                </button>
              ))}
            </div>
          </div>

          {/* On Loss action */}
          <div className="space-y-1">
            <label className="text-[11px] text-muted-foreground font-medium">On Loss</label>
            <div className="flex gap-1.5">
              {(["none", "reset", "increase"] as const).map((action) => (
                <button
                  key={action}
                  onClick={() => update({ onLossAction: action })}
                  disabled={state.running}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold transition-all ${
                    config.onLossAction === action
                      ? "casino-neon-gradient text-black"
                      : "bg-casino-surface text-[hsl(0,0%,55%)] border border-casino-border"
                  }`}
                >
                  {action === "none" ? "Keep" : action === "reset" ? "Reset" : `+${config.increasePercent}%`}
                </button>
              ))}
            </div>
          </div>

          {/* Increase % */}
          {(config.onWinAction === "increase" || config.onLossAction === "increase") && (
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground font-medium">Increase %</label>
              <Input
                type="number"
                value={config.increasePercent}
                onChange={(e) => update({ increasePercent: parseInt(e.target.value) || 50 })}
                min={1}
                max={500}
                className="h-8 bg-casino-surface border-casino-border text-white text-sm"
                disabled={state.running}
              />
            </div>
          )}

          {/* Running stats */}
          {state.running && (
            <div className="grid grid-cols-3 gap-2 py-2">
              <div className="text-center">
                <div className="text-[10px] text-muted-foreground">Bets</div>
                <div className="text-sm font-bold text-white">{state.betCount}/{config.maxBets}</div>
              </div>
              <div className="text-center">
                <div className="text-[10px] text-muted-foreground">W/L</div>
                <div className="text-sm font-bold text-white">{state.wins}/{state.losses}</div>
              </div>
              <div className="text-center">
                <div className="text-[10px] text-muted-foreground">Profit</div>
                <div className={`text-sm font-bold ${state.totalProfit >= 0 ? "casino-neon-text" : "text-[hsl(1,83%,63%)]"}`}>
                  {state.totalProfit >= 0 ? "+" : ""}{state.totalProfit.toFixed(2)}
                </div>
              </div>
            </div>
          )}

          {/* Start / Stop */}
          {state.running ? (
            <Button onClick={onStop} className="w-full h-9 bg-[hsl(1,83%,50%)] hover:bg-[hsl(1,83%,45%)] text-white font-semibold gap-2">
              <Square className="h-3.5 w-3.5" /> Stop Auto Bet
            </Button>
          ) : (
            <Button onClick={onStart} disabled={disabled} className="w-full h-9 casino-neon-gradient text-black font-semibold hover:opacity-90 gap-2">
              <Bot className="h-3.5 w-3.5" /> Start Auto Bet
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
