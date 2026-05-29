import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import { useAutoBet } from "@/hooks/useAutoBet";
import AutoBetPanel from "@/components/casino/AutoBetPanel";
import QuickBetChips from "@/components/casino/QuickBetChips";
import { CircleDot } from "lucide-react";
import { playWin, playLoss, playBetPlaced } from "@/lib/sounds";

const SEGMENTS = [
  { multiplier: 0, color: "hsl(0,0%,20%)", label: "0x" },
  { multiplier: 1.2, color: "hsl(210,70%,50%)", label: "1.2x" },
  { multiplier: 0, color: "hsl(0,0%,20%)", label: "0x" },
  { multiplier: 1.5, color: "hsl(150,60%,45%)", label: "1.5x" },
  { multiplier: 0, color: "hsl(0,0%,20%)", label: "0x" },
  { multiplier: 2, color: "hsl(45,90%,55%)", label: "2x" },
  { multiplier: 0, color: "hsl(0,0%,20%)", label: "0x" },
  { multiplier: 3, color: "hsl(280,60%,55%)", label: "3x" },
  { multiplier: 0, color: "hsl(0,0%,20%)", label: "0x" },
  { multiplier: 5, color: "hsl(0,75%,55%)", label: "5x" },
  { multiplier: 0, color: "hsl(0,0%,20%)", label: "0x" },
  { multiplier: 1.2, color: "hsl(210,70%,50%)", label: "1.2x" },
  { multiplier: 0, color: "hsl(0,0%,20%)", label: "0x" },
  { multiplier: 1.5, color: "hsl(150,60%,45%)", label: "1.5x" },
  { multiplier: 0, color: "hsl(0,0%,20%)", label: "0x" },
  { multiplier: 2, color: "hsl(45,90%,55%)", label: "2x" },
  { multiplier: 0, color: "hsl(0,0%,20%)", label: "0x" },
  { multiplier: 10, color: "hsl(var(--casino-neon))", label: "10x" },
  { multiplier: 0, color: "hsl(0,0%,20%)", label: "0x" },
  { multiplier: 1.5, color: "hsl(150,60%,45%)", label: "1.5x" },
];

export default function WheelGame() {
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const [betAmount, setBetAmount] = useState("1");
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [idleRot, setIdleRot] = useState(0);
  const [lastResult, setLastResult] = useState<{ multiplier: number; payout: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const autoBet = useAutoBet(betAmount, setBetAmount);
  const autoBetTimerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => { fetchBalance(); }, [fetchBalance]);
  useEffect(() => () => { if (autoBetTimerRef.current) clearTimeout(autoBetTimerRef.current); }, []);

  // Cinematic idle: wheel keeps rotating slowly between spins
  useEffect(() => {
    if (spinning) return;
    let raf = 0; let last = performance.now();
    const tick = (t: number) => {
      setIdleRot((r) => r + (t - last) * 0.018);
      last = t;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [spinning]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    const size = canvas.width;
    const center = size / 2;
    const radius = center - 4;
    const segAngle = (2 * Math.PI) / SEGMENTS.length;
    ctx.clearRect(0, 0, size, size);
    SEGMENTS.forEach((seg, i) => {
      const start = i * segAngle - Math.PI / 2;
      const end = start + segAngle;
      ctx.beginPath(); ctx.moveTo(center, center); ctx.arc(center, center, radius, start, end); ctx.closePath();
      ctx.fillStyle = seg.color; ctx.fill(); ctx.strokeStyle = "hsl(220,15%,12%)"; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.save(); ctx.translate(center, center); ctx.rotate(start + segAngle / 2); ctx.textAlign = "right";
      ctx.fillStyle = seg.multiplier > 0 ? "#fff" : "hsl(220,10%,40%)";
      ctx.font = `bold ${seg.multiplier >= 5 ? 11 : 9}px system-ui`; ctx.fillText(seg.label, radius - 8, 3); ctx.restore();
    });
    ctx.beginPath(); ctx.arc(center, center, 14, 0, 2 * Math.PI);
    ctx.fillStyle = "hsl(220,15%,10%)"; ctx.fill(); ctx.strokeStyle = "hsl(var(--casino-neon))"; ctx.lineWidth = 2; ctx.stroke();
  }, []);

  const executeBet = useCallback(async () => {
    setSpinning(true);
    playBetPlaced();
    try {
      const res = await placeBet("wheel", parseFloat(betAmount));
      if (res?.success) {
        const segIdx = res.result.segment_index;
        const segAngle = 360 / SEGMENTS.length;
        const targetAngle = 360 - (segIdx * segAngle + segAngle / 2);
        const spins = 5 + Math.random() * 3;
        const finalRotation = rotation + spins * 360 + targetAngle;
        setRotation(finalRotation);

        setTimeout(() => {
          const profit = res.is_win ? res.payout - parseFloat(betAmount) : -parseFloat(betAmount);
          setLastResult({ multiplier: res.multiplier, payout: res.payout });
          if (res.is_win) { playWin(); toast.success(`Won ${res.payout.toFixed(2)} USDT at ${res.multiplier}x!`); }
          else { playLoss(); toast.error("No win this time"); }
          setSpinning(false);

          if (autoBet.state.running) {
            const shouldContinue = autoBet.onResult(res.is_win, profit);
            if (shouldContinue) autoBetTimerRef.current = setTimeout(executeBet, 1000);
          }
        }, 3500);
      } else { toast.error(res?.error || "Bet failed"); setSpinning(false); }
    } catch (e: any) { toast.error(e.message); setSpinning(false); autoBet.stop(); }
  }, [betAmount, rotation, placeBet, autoBet]);

  const handleSpin = () => executeBet();
  const handleAutoStart = () => { autoBet.start(); setTimeout(executeBet, 100); };

  return (
    <div className="casino-glass rounded-2xl overflow-hidden">
      <div className="flex items-center gap-3 p-5 border-b border-casino-border">
        <CircleDot className="h-5 w-5 casino-neon-text" />
        <h2 className="font-bold text-white">Wheel</h2>
      </div>

      <div className="p-5 space-y-5">
        <div className="flex flex-col items-center">
          <div className="relative">
            <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1 z-10 w-0 h-0 border-l-[8px] border-r-[8px] border-t-[14px] border-l-transparent border-r-transparent border-t-casino-neon" />
            <div style={{
              transform: `rotate(${spinning ? rotation : rotation + idleRot}deg)`,
              transition: spinning ? "transform 3.5s cubic-bezier(0.17, 0.67, 0.12, 0.99)" : "none",
            }}>
              <canvas ref={canvasRef} width={260} height={260} className="rounded-full" />
            </div>
          </div>
          {lastResult && !spinning && (
            <div className={`mt-4 text-center text-2xl font-bold ${lastResult.multiplier > 0 ? "casino-neon-text" : "text-[hsl(1,83%,63%)]"}`}>
              {lastResult.multiplier > 0 ? `${lastResult.multiplier}x — +${lastResult.payout.toFixed(2)} USDT` : "0x — No Win"}
            </div>
          )}
        </div>

        <QuickBetChips value={betAmount} onChange={setBetAmount} disabled={autoBet.state.running} />
        <div className="flex gap-2">
          <Input type="number" value={betAmount} onChange={(e) => setBetAmount(e.target.value)} min={0.1} step={0.1}
            className="flex-1 bg-casino-surface border-casino-border text-white" disabled={autoBet.state.running} />
          <Button onClick={() => setBetAmount((parseFloat(betAmount) / 2).toFixed(2))} variant="outline" size="sm"
            className="border-casino-border bg-casino-surface text-[hsl(0,0%,55%)] hover:text-white" disabled={autoBet.state.running}>½</Button>
          <Button onClick={() => setBetAmount((parseFloat(betAmount) * 2).toFixed(2))} variant="outline" size="sm"
            className="border-casino-border bg-casino-surface text-[hsl(0,0%,55%)] hover:text-white" disabled={autoBet.state.running}>2x</Button>
        </div>

        <Button onClick={handleSpin} disabled={loading || spinning || autoBet.state.running} className="w-full casino-neon-gradient text-black font-semibold h-11 hover:opacity-90">
          {spinning ? "Spinning..." : `Spin — ${betAmount} USDT`}
        </Button>

        <AutoBetPanel config={autoBet.config} setConfig={autoBet.setConfig} state={autoBet.state}
          onStart={handleAutoStart} onStop={autoBet.stop} disabled={loading || spinning} />
      </div>
    </div>
  );
}
