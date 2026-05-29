import { Button } from "@/components/ui/button";

interface Props {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  chips?: number[];
}

export default function QuickBetChips({ value, onChange, disabled, chips = [1, 5, 10, 25, 100] }: Props) {
  const current = parseFloat(value || "0");
  return (
    <div className="grid grid-cols-5 gap-1.5">
      {chips.map((c) => {
        const active = current === c;
        return (
          <button
            key={c}
            type="button"
            disabled={disabled}
            onClick={() => onChange(c.toFixed(2))}
            className={`py-2 rounded-lg text-xs font-bold tabular-nums transition-all border ${
              active
                ? "casino-neon-gradient text-black border-transparent shadow-[0_0_12px_hsl(var(--casino-neon)/0.4)]"
                : "bg-casino-surface text-[hsl(0,0%,70%)] border-casino-border hover:border-[hsl(var(--casino-neon)/0.4)] hover:text-white"
            } disabled:opacity-50`}
          >
            ${c}
          </button>
        );
      })}
    </div>
  );
}
