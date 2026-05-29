import { useState } from "react";

import { Plus, Minus, Layers, Repeat, Zap, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useDtxStore, type Stake, type RiskLevel } from "@/store/dtxStore";
import { cn } from "@/lib/utils";

interface DtxBetPanelProps {
  /** Called when player presses Place Bet for a stake */
  onPlaceBet?: (stake: Stake) => Promise<void> | void;
  /** Called when player cashes out a stake */
  onCashout?: (stakeId: string) => Promise<void> | void;
  /** Whether a round is currently in progress (enables Cashout, disables Place) */
  inRound?: boolean;
  /** Live multiplier shown for cashout preview */
  liveMultiplier?: number;
  /** Win chance % (0-100) for the configured stake */
  winChance?: number;
  /** Min/Max bet limits */
  minBet?: number;
  maxBet?: number;
}

export function DtxBetPanel({
  onPlaceBet,
  onCashout,
  inRound = false,
  liveMultiplier,
  winChance,
  minBet = 0.1,
  maxBet = 10000,
}: DtxBetPanelProps) {
  const { stakes, addStake, removeStake, updateStake, balance } = useDtxStore();

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-dtx-mint" />
          <span className="font-display text-sm font-semibold text-dtx-text">Bet Panel</span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={addStake}
          disabled={stakes.length >= 3}
          className="h-7 px-2 text-xs text-dtx-muted hover:text-dtx-mint"
        >
          <Plus className="h-3.5 w-3.5 mr-1" />
          Add stake
        </Button>
      </div>

      {stakes.map((stake, idx) => (
        <div key={stake.id} className="animate-fade-in">
          <StakeCard
            stake={stake}
            index={idx + 1}
            showRemove={stakes.length > 1}
            onRemove={() => removeStake(stake.id)}
            onChange={(patch) => updateStake(stake.id, patch)}
            onPlace={() => onPlaceBet?.(stake)}
            onCashout={() => onCashout?.(stake.id)}
            inRound={inRound}
            liveMultiplier={liveMultiplier}
            winChance={winChance}
            balance={balance}
            minBet={minBet}
            maxBet={maxBet}
          />
        </div>
      ))}
    </div>
  );
}

interface StakeCardProps {
  stake: Stake;
  index: number;
  showRemove: boolean;
  onRemove: () => void;
  onChange: (patch: Partial<Stake>) => void;
  onPlace: () => void;
  onCashout: () => void;
  inRound: boolean;
  liveMultiplier?: number;
  winChance?: number;
  balance: number;
  minBet: number;
  maxBet: number;
}

function StakeCard({
  stake, index, showRemove, onRemove, onChange, onPlace, onCashout,
  inRound, liveMultiplier, winChance, balance, minBet, maxBet,
}: StakeCardProps) {
  const [submitting, setSubmitting] = useState(false);

  const setAmount = (v: number) => {
    const clamped = Math.max(minBet, Math.min(maxBet, Number.isFinite(v) ? v : minBet));
    onChange({ amount: Number(clamped.toFixed(2)) });
  };

  const profitOnWin = (stake.amount * stake.autoCashout - stake.amount).toFixed(2);
  const cashoutNow = liveMultiplier ? (stake.amount * liveMultiplier).toFixed(2) : null;

  const handlePlace = async () => {
    setSubmitting(true);
    try {
      await onPlace();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl dtx-panel p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-dtx-muted">
          Stake {index}
        </span>
        {showRemove && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onRemove}
            className="h-6 w-6 p-0 text-dtx-muted hover:text-dtx-loss"
          >
            <Minus className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <Tabs value={stake.mode} onValueChange={(v) => onChange({ mode: v as "manual" | "auto" })}>
        <TabsList className="grid w-full grid-cols-2 bg-dtx-bg/60 h-8 p-0.5">
          <TabsTrigger value="manual" className="text-xs h-7 data-[state=active]:bg-dtx-mint data-[state=active]:text-dtx-bg">
            Manual
          </TabsTrigger>
          <TabsTrigger value="auto" className="text-xs h-7 data-[state=active]:bg-dtx-mint data-[state=active]:text-dtx-bg">
            Auto
          </TabsTrigger>
        </TabsList>

        <TabsContent value="manual" className="mt-3 space-y-3">
          <AmountField stake={stake} setAmount={setAmount} balance={balance} />
          <CashoutField stake={stake} onChange={onChange} />
        </TabsContent>

        <TabsContent value="auto" className="mt-3 space-y-3">
          <AmountField stake={stake} setAmount={setAmount} balance={balance} />
          <CashoutField stake={stake} onChange={onChange} />
          <RiskSelector value={stake.risk} onChange={(risk) => onChange({ risk })} />
          <div className="flex items-center justify-between rounded-md bg-dtx-bg/60 px-3 py-2">
            <div className="flex items-center gap-2">
              <Repeat className="h-3.5 w-3.5 text-dtx-mint" />
              <span className="text-xs text-dtx-text">Auto-bet</span>
            </div>
            <Switch
              checked={stake.active}
              onCheckedChange={(active) => onChange({ active })}
            />
          </div>
        </TabsContent>
      </Tabs>

      <div className="grid grid-cols-2 gap-2 text-center">
        <Stat label="Profit on win" value={`$${profitOnWin}`} accent />
        <Stat
          label={inRound ? "Cash out value" : "Win chance"}
          value={inRound && cashoutNow ? `$${cashoutNow}` : winChance != null ? `${winChance.toFixed(2)}%` : "—"}
        />
      </div>

      {inRound ? (
        <Button
          onClick={onCashout}
          className="w-full h-11 bg-dtx-gold text-dtx-bg hover:bg-dtx-gold/90 font-bold tracking-wide animate-pulse-mint"
        >
          <Zap className="h-4 w-4 mr-2" />
          Cash Out @ {liveMultiplier?.toFixed(2)}x
        </Button>
      ) : (
        <Button
          onClick={handlePlace}
          disabled={submitting || stake.amount <= 0 || stake.amount > balance}
          className="w-full h-11 bg-dtx-mint text-dtx-bg hover:bg-dtx-mint-bright font-bold tracking-wide shadow-[0_0_24px_hsl(var(--dtx-mint)/0.45)] disabled:opacity-50 disabled:shadow-none"
        >
          {submitting ? "Placing…" : `Place Bet — $${stake.amount.toFixed(2)}`}
        </Button>
      )}

      <div className="flex items-center justify-center gap-1.5 text-[10px] text-dtx-muted">
        <Shield className="h-3 w-3" />
        <span>Provably fair · server-seeded</span>
      </div>
    </div>
  );
}

function AmountField({
  stake, setAmount, balance,
}: { stake: Stake; setAmount: (v: number) => void; balance: number }) {
  return (
    <div>
      <div className="flex items-center justify-between text-[11px] mb-1">
        <span className="text-dtx-muted">Bet amount</span>
        <span className="font-mono text-dtx-muted">Bal: ${balance.toFixed(2)}</span>
      </div>
      <div className="flex gap-1.5">
        <Input
          type="number"
          value={stake.amount}
          onChange={(e) => setAmount(parseFloat(e.target.value))}
          step="0.1"
          min={0}
          className="h-9 bg-dtx-bg border-dtx-border text-dtx-text font-mono tabular-nums focus-visible:ring-dtx-mint"
        />
        <QuickBtn onClick={() => setAmount(stake.amount / 2)}>½</QuickBtn>
        <QuickBtn onClick={() => setAmount(stake.amount * 2)}>2×</QuickBtn>
        <QuickBtn onClick={() => setAmount(balance)}>Max</QuickBtn>
      </div>
    </div>
  );
}

function CashoutField({
  stake, onChange,
}: { stake: Stake; onChange: (patch: Partial<Stake>) => void }) {
  return (
    <div>
      <div className="flex items-center justify-between text-[11px] mb-1">
        <span className="text-dtx-muted">Auto cash out</span>
        <span className="font-mono text-dtx-mint">{stake.autoCashout.toFixed(2)}×</span>
      </div>
      <Input
        type="number"
        value={stake.autoCashout}
        onChange={(e) => onChange({ autoCashout: Math.max(1.01, parseFloat(e.target.value) || 1.01) })}
        step="0.1"
        min={1.01}
        className="h-9 bg-dtx-bg border-dtx-border text-dtx-text font-mono tabular-nums focus-visible:ring-dtx-mint"
      />
    </div>
  );
}

function RiskSelector({
  value, onChange,
}: { value: RiskLevel; onChange: (r: RiskLevel) => void }) {
  const opts: RiskLevel[] = ["low", "medium", "high"];
  return (
    <div>
      <p className="text-[11px] text-dtx-muted mb-1">Risk level</p>
      <div className="grid grid-cols-3 gap-1">
        {opts.map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => onChange(o)}
            className={cn(
              "h-8 rounded-md text-xs font-semibold uppercase tracking-wider transition-colors",
              value === o
                ? "bg-dtx-mint/20 text-dtx-mint-bright ring-1 ring-dtx-mint/50"
                : "bg-dtx-bg/60 text-dtx-muted hover:text-dtx-text",
            )}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

function QuickBtn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-9 min-w-[40px] px-2 rounded-md bg-dtx-bg/80 border border-dtx-border text-xs font-semibold text-dtx-muted hover:text-dtx-mint hover:border-dtx-mint/40 transition-colors"
    >
      {children}
    </button>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-md bg-dtx-bg/60 px-2 py-1.5">
      <p className="text-[10px] uppercase tracking-wider text-dtx-muted">{label}</p>
      <p className={cn("font-mono text-sm font-semibold tabular-nums", accent ? "text-dtx-mint" : "text-dtx-text")}>
        {value}
      </p>
    </div>
  );
}
