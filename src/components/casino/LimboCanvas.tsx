import { useEffect, useRef } from "react";

/**
 * SlotsWinner-mood Limbo canvas.
 *
 * Idle: a rocket continuously climbs through a starfield, multiplier ticks up,
 * then either crosses a randomly chosen target line (green burst) or "busts"
 * below it (red flash). When the host passes a real `result`, the next round
 * uses that exact roll so the visual matches the user's actual outcome.
 */
export default function LimboCanvas({
  target,
  liveResult,
  className,
}: {
  /** The user's chosen target multiplier (line drawn across the sky) */
  target: number;
  /** When set, the next animated round will resolve to this exact multiplier */
  liveResult: { mult: number; win: boolean } | null;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ target, liveResult });

  useEffect(() => {
    stateRef.current.target = target;
    stateRef.current.liveResult = liveResult;
  }, [target, liveResult]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let W = 0, H = 0, dpr = 1;
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      W = r.width; H = r.height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(W * dpr);
      canvas.height = Math.floor(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    // Stars
    const stars = Array.from({ length: 90 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: Math.random() * 1.4 + 0.3,
      sp: 0.05 + Math.random() * 0.25,
      tw: Math.random() * Math.PI * 2,
    }));

    type Particle = { x: number; y: number; vx: number; vy: number; life: number; r: number; col: string };
    let parts: Particle[] = [];

    const burst = (x: number, y: number, color: string) => {
      for (let i = 0; i < 60; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 60 + Math.random() * 240;
        parts.push({
          x, y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 0.8 + Math.random() * 0.6,
          r: 1 + Math.random() * 3,
          col: color,
        });
      }
    };

    // Round state
    type Round = { mult: number; win: boolean; t0: number; dur: number; phase: "fly" | "boom" | "wait" };
    const newRound = (): Round => {
      const live = stateRef.current.liveResult;
      const tgt = stateRef.current.target;
      let mult: number, win: boolean;
      if (live) {
        mult = live.mult;
        win = live.win;
        stateRef.current.liveResult = null; // consume
      } else {
        // synthetic round for idle loop
        mult = 1 + Math.random() * Math.random() * 18;
        win = mult >= tgt;
      }
      return { mult, win, t0: performance.now(), dur: 1400 + Math.min(1200, mult * 80), phase: "fly" };
    };
    let round: Round = newRound();

    let raf = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);

      // ---- background ----
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "#0a0220");
      g.addColorStop(0.5, "#1a0b3d");
      g.addColorStop(1, "#3a0a5e");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      // sun glow
      const glow = ctx.createRadialGradient(W * 0.5, H * 1.05, 0, W * 0.5, H * 1.05, H * 1.1);
      glow.addColorStop(0, "rgba(255,180,0,0.35)");
      glow.addColorStop(1, "rgba(255,180,0,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);

      // stars (parallax scroll)
      for (const s of stars) {
        s.y += s.sp / 1000;
        if (s.y > 1) s.y = 0;
        s.tw += 0.04;
        const a = 0.5 + Math.sin(s.tw) * 0.5;
        ctx.fillStyle = `rgba(255,255,255,${(a * 0.85).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x * W, s.y * H, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // ---- target line ----
      const tgt = stateRef.current.target;
      const targetY = H - Math.min(H * 0.85, Math.log2(Math.max(1.01, tgt)) * H * 0.18 + 30);
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = "rgba(255,204,0,0.85)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, targetY);
      ctx.lineTo(W, targetY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#ffcc00";
      ctx.font = "900 11px 'Space Mono', monospace";
      ctx.textAlign = "right";
      ctx.fillText(`TARGET ${tgt.toFixed(2)}x`, W - 10, targetY - 6);

      // ---- round logic ----
      const elapsed = (now - round.t0) / 1000;
      let curMult = 1;
      if (round.phase === "fly") {
        const p = Math.min(1, elapsed / (round.dur / 1000));
        curMult = 1 + (round.mult - 1) * (1 - Math.pow(1 - p, 2));
        if (p >= 1) {
          round.phase = "boom";
          round.t0 = now;
          const py = H - Math.min(H * 0.85, Math.log2(Math.max(1.01, round.mult)) * H * 0.18 + 30);
          burst(W * 0.5, py, round.win ? "0,255,136" : "255,58,94");
        }
      } else if (round.phase === "boom") {
        curMult = round.mult;
        if ((now - round.t0) / 1000 > 1.0) {
          round.phase = "wait";
          round.t0 = now;
        }
      } else {
        curMult = 1;
        if ((now - round.t0) / 1000 > 0.7) round = newRound();
      }

      // ---- rocket ----
      const rocketY = H - Math.min(H * 0.85, Math.log2(Math.max(1.01, curMult)) * H * 0.18 + 30);
      const rocketX = W * 0.5 + Math.sin(now / 400) * 6;
      if (round.phase !== "boom") {
        // exhaust trail
        for (let i = 0; i < 3; i++) {
          parts.push({
            x: rocketX + (Math.random() - 0.5) * 10,
            y: rocketY + 18 + Math.random() * 8,
            vx: (Math.random() - 0.5) * 30,
            vy: 80 + Math.random() * 60,
            life: 0.4 + Math.random() * 0.3,
            r: 2 + Math.random() * 3,
            col: "255,180,40",
          });
        }
        drawRocket(ctx, rocketX, rocketY);
      }

      // particles
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life -= 0.02;
        p.x += p.vx * 0.016;
        p.y += p.vy * 0.016;
        p.vy += 1.5;
        if (p.life <= 0) { parts.splice(i, 1); continue; }
        const a = Math.max(0, p.life);
        ctx.fillStyle = `rgba(${p.col},${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // ---- multiplier readout ----
      const showMult = round.phase === "boom" ? round.mult : curMult;
      const color = round.phase === "boom"
        ? round.win ? "#3dd9a6" : "#ff3a5e"
        : curMult < 1.5 ? "#ffffff"
        : curMult < 3 ? "#ffcc00"
        : curMult < 6 ? "#ff8800"
        : "#ff3a5e";
      ctx.shadowColor = color;
      ctx.shadowBlur = 30;
      ctx.fillStyle = color;
      ctx.font = "900 56px 'Space Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText(`${showMult.toFixed(2)}x`, W / 2, H * 0.45);
      ctx.shadowBlur = 0;

      if (round.phase === "boom") {
        ctx.fillStyle = round.win ? "#3dd9a6" : "#ff3a5e";
        ctx.font = "900 14px 'Space Mono', monospace";
        ctx.fillText(round.win ? "YOU WIN!" : "BUSTED", W / 2, H * 0.45 + 28);
      }

      // top-left LIVE chip
      ctx.fillStyle = "rgba(0,255,136,0.9)";
      ctx.beginPath();
      ctx.arc(14, 14, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#3dd9a6";
      ctx.font = "900 10px 'Space Mono', monospace";
      ctx.textAlign = "left";
      ctx.fillText("LIVE ROUND", 24, 18);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className={className ?? "absolute inset-0 w-full h-full"}
      style={{ display: "block" }}
    />
  );
}

function drawRocket(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = "#ff8800";
  ctx.shadowBlur = 18;
  // body
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.lineTo(7, 6);
  ctx.lineTo(-7, 6);
  ctx.closePath();
  ctx.fill();
  // window
  ctx.fillStyle = "#00e6ff";
  ctx.beginPath();
  ctx.arc(0, -4, 2.5, 0, Math.PI * 2);
  ctx.fill();
  // fins
  ctx.fillStyle = "#ff3a5e";
  ctx.beginPath();
  ctx.moveTo(-7, 6); ctx.lineTo(-12, 12); ctx.lineTo(-4, 8); ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(7, 6); ctx.lineTo(12, 12); ctx.lineTo(4, 8); ctx.closePath();
  ctx.fill();
  // flame
  ctx.shadowBlur = 22;
  ctx.shadowColor = "#ffcc00";
  ctx.fillStyle = "#ffcc00";
  ctx.beginPath();
  ctx.moveTo(-3, 7); ctx.lineTo(0, 16); ctx.lineTo(3, 7); ctx.closePath();
  ctx.fill();
  ctx.restore();
}
