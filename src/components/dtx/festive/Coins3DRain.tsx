import { useMemo } from "react";

/** CSS-only 3D coin rain. Each coin is a flipping disc moving on its own Z plane. */
export default function Coins3DRain({ count = 36 }: { count?: number }) {
  const coins = useMemo(() => Array.from({ length: count }).map((_, i) => {
    const z = -200 + (i % 9) * 60;       // depth
    const x = ((i * 113) % 100);         // %
    const dur = 5 + ((i * 7) % 60) / 10; // seconds
    const delay = -((i * 0.37) % 6);     // negative for staggered start
    const size = 18 + (i % 5) * 8;
    const hue = i % 4 === 0 ? 28 : i % 5 === 0 ? 320 : 45;
    return { i, z, x, dur, delay, size, hue };
  }), [count]);

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none" style={{ perspective: 1000 }} aria-hidden>
      {coins.map((c) => (
        <span
          key={c.i}
          className="absolute top-0 motion-safe:animate-coin-3d [transform-style:preserve-3d]"
          style={{
            left: `${c.x}%`,
            width: c.size,
            height: c.size,
            // @ts-ignore custom CSS vars
            "--cx": "0px",
            "--cz": `${c.z}px`,
            animationDuration: `${c.dur}s`,
            animationDelay: `${c.delay}s`,
          } as React.CSSProperties}
        >
          <span
            className="absolute inset-0 rounded-full"
            style={{
              background: `radial-gradient(circle at 30% 30%, hsl(${c.hue} 100% 78%), hsl(${c.hue} 95% 50%) 60%, hsl(${c.hue} 90% 30%))`,
              boxShadow: `0 0 ${c.size}px hsla(${c.hue}, 100%, 60%, 0.85), inset 0 0 6px rgba(0,0,0,0.4)`,
              border: `1px solid hsla(${c.hue}, 100%, 80%, 0.9)`,
            }}
          />
        </span>
      ))}
    </div>
  );
}
