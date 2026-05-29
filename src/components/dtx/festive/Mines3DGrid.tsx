import React from "react";

export type MinesCellState = "hidden" | "safe" | "mine" | "disabled";

export type Mines3DGridProps = {
  states: MinesCellState[];
  onReveal?: (index: number) => void;
  disabled?: boolean;
  className?: string;
};

function Mines3DGrid({ states, onReveal, disabled, className }: Mines3DGridProps) {
  return (
    <div className={className ?? "w-full aspect-square max-w-[420px] mx-auto"}>
      <div className="grid grid-cols-5 gap-2 h-full">
        {Array.from({ length: 25 }, (_, i) => {
          const state = states[i] ?? "hidden";
          const clickable = !disabled && state === "hidden";
          const label = state === "safe" ? "✓" : state === "mine" ? "💣" : "";
          return (
            <button
              key={i}
              type="button"
              disabled={!clickable}
              onClick={() => clickable && onReveal?.(i)}
              className="rounded-xl border text-lg font-bold transition-transform active:scale-95 disabled:cursor-default"
              style={{
                background: state === "safe" ? "#123d2b" : state === "mine" ? "#46111b" : "#0B1F17",
                borderColor: state === "safe" ? "#3dd9a644" : state === "mine" ? "#ff335544" : "#1fb97f44",
                color: state === "safe" ? "#3dd9a6" : state === "mine" ? "#ff6b6b" : "#ffffff",
              }}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default React.memo(Mines3DGrid);
