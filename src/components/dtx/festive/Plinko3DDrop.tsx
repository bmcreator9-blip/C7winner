import React from "react";

export type Plinko3DDropProps = {
  slotCount: number;
  targetSlot: number | null;
  dropping: boolean;
  onLanded?: () => void;
  className?: string;
};

function Plinko3DDrop({ slotCount, targetSlot, className }: Plinko3DDropProps) {
  const rows = Math.max(4, slotCount - 1);
  return (
    <div className={className ?? "w-full aspect-[4/5]"} aria-hidden>
      <div className="relative h-full w-full p-4">
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="flex justify-center gap-3" style={{ marginTop: r === 0 ? 10 : 12 }}>
            {Array.from({ length: r + 2 }, (_, c) => (
              <span key={c} className="h-2.5 w-2.5 rounded-full bg-white/35" />
            ))}
          </div>
        ))}
        <div className="absolute left-3 right-3 bottom-4 grid gap-1" style={{ gridTemplateColumns: `repeat(${slotCount}, minmax(0, 1fr))` }}>
          {Array.from({ length: slotCount }, (_, i) => (
            <span key={i} className="h-8 rounded-md border" style={{ background: i === targetSlot ? "#ffcc0022" : "#0B1F17", borderColor: i === targetSlot ? "#ffcc00" : "#ffffff22" }} />
          ))}
        </div>
      </div>
    </div>
  );
}

export default React.memo(Plinko3DDrop);
