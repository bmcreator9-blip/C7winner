import { Bomb, TrendingUp, Dice5, CircleDot, Crown, Spade } from "lucide-react";

const CARDS = [
  { name: "Crash",    Icon: TrendingUp, from: "#ff5b3a", to: "#ff2e6a", x: "6%",  y: "18%", rot: -14, delay: "0s",   size: 130 },
  { name: "Mines",    Icon: Bomb,       from: "#3dd9a6", to: "#ff7a00", x: "82%", y: "12%", rot: 12,  delay: "0.6s", size: 120 },
  { name: "Dice",     Icon: Dice5,      from: "#a78bfa", to: "#7c3aed", x: "12%", y: "70%", rot: 9,   delay: "1.2s", size: 110 },
  { name: "Roulette", Icon: CircleDot,  from: "#22d3ee", to: "#0ea5e9", x: "78%", y: "66%", rot: -10, delay: "0.3s", size: 130 },
  { name: "Slots",    Icon: Crown,      from: "#fbbf24", to: "#f97316", x: "44%", y: "8%",  rot: -4,  delay: "0.9s", size: 100 },
  { name: "Cards",    Icon: Spade,      from: "#34d399", to: "#10b981", x: "48%", y: "78%", rot: 6,   delay: "1.5s", size: 100 },
];

export default function FloatingGameCards() {
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden" style={{ perspective: 1400 }} aria-hidden>
      {CARDS.map((c) => (
        <div
          key={c.name}
          className="absolute motion-safe:animate-float-slow"
          style={{
            left: c.x, top: c.y, width: c.size, height: c.size * 1.2,
            // @ts-ignore
            "--tw-rotate": `${c.rot}deg`,
            transform: `rotateY(${c.rot}deg) rotateX(8deg)`,
            animationDelay: c.delay,
            transformStyle: "preserve-3d",
          } as React.CSSProperties}
        >
          <div
            className="w-full h-full rounded-2xl ring-1 ring-white/15 backdrop-blur-sm shadow-[0_30px_60px_-20px_rgba(0,0,0,0.6)] grid place-items-center"
            style={{
              background: `linear-gradient(140deg, ${c.from}, ${c.to})`,
              boxShadow: `0 25px 60px -10px ${c.to}66, 0 0 40px ${c.from}55`,
              transform: "rotateY(-6deg)",
            }}
          >
            <c.Icon className="text-white/95" style={{ width: c.size * 0.45, height: c.size * 0.45 }} strokeWidth={1.6} />
            <div
              className="absolute inset-0 rounded-2xl"
              style={{
                background: "linear-gradient(120deg, rgba(255,255,255,0.35), transparent 40%, transparent 70%, rgba(255,255,255,0.15))",
                mixBlendMode: "overlay",
              }}
            />
            <div className="absolute bottom-2 inset-x-0 text-center text-[10px] font-extrabold uppercase tracking-[0.25em] text-white/95">
              {c.name}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
