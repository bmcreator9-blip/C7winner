import React from "react";

const pipLayouts: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

function Dice3D({ result, className }: { rolling: boolean; result: number; className?: string }) {
  const value = Math.max(1, Math.min(6, Math.round(result || 1)));
  const pips = new Set(pipLayouts[value] ?? pipLayouts[1]);
  return (
    <div className={className ?? "w-full aspect-square"} aria-hidden>
      <div className="h-full w-full rounded-2xl bg-white border border-black/10 grid grid-cols-3 grid-rows-3 gap-2 p-5 shadow-sm">
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} className={`rounded-full ${pips.has(i) ? "bg-black" : "bg-transparent"}`} />
        ))}
      </div>
    </div>
  );
}

export default React.memo(Dice3D);
