import { useEffect, useRef } from "react";

interface Coin {
  x: number; y: number; r: number; vy: number; vx: number;
  rot: number; vrot: number; hue: number; depth: number;
}

export default function CoinRain({ density = 60 }: { density?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let coins: Coin[] = [];
    let w = 0, h = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const parent = canvas.parentElement!;
      w = parent.offsetWidth; h = parent.offsetHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = w + "px"; canvas.style.height = h + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const make = (init = false): Coin => {
      const depth = Math.random();
      return {
        x: Math.random() * w,
        y: init ? Math.random() * h : -20 - Math.random() * 200,
        r: 6 + depth * 16,
        vy: 0.6 + depth * 2.4,
        vx: (Math.random() - 0.5) * 0.4,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.06,
        hue: Math.random() < 0.7 ? 45 : (Math.random() < 0.5 ? 28 : 320),
        depth,
      };
    };
    coins = Array.from({ length: density }, () => make(true));

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      for (const c of coins) {
        c.y += c.vy; c.x += c.vx; c.rot += c.vrot;
        if (c.y - c.r > h) Object.assign(c, make());

        const grd = ctx.createRadialGradient(c.x, c.y, c.r * 0.2, c.x, c.y, c.r);
        grd.addColorStop(0, `hsla(${c.hue}, 100%, 75%, ${0.9 * (0.4 + c.depth)})`);
        grd.addColorStop(0.6, `hsla(${c.hue}, 95%, 55%, ${0.8 * (0.3 + c.depth)})`);
        grd.addColorStop(1, `hsla(${c.hue}, 90%, 35%, 0)`);

        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        ctx.shadowColor = `hsla(${c.hue}, 100%, 60%, 0.9)`;
        ctx.shadowBlur = c.r * 1.2;
        ctx.scale(Math.abs(Math.cos(c.rot * 1.4)) * 0.6 + 0.4, 1);
        ctx.beginPath();
        ctx.arc(0, 0, c.r, 0, Math.PI * 2);
        ctx.fillStyle = grd;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = `hsla(${c.hue}, 100%, 80%, 0.8)`;
        ctx.stroke();
        ctx.restore();
      }
      raf = requestAnimationFrame(draw);
    };
    draw();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [density]);

  return <canvas ref={ref} className="absolute inset-0 pointer-events-none" style={{ zIndex: 1 }} aria-hidden />;
}
