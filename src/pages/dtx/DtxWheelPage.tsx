import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Loader2, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const SEGMENTS = [
  { label: "$1",   color: "#7c3aed" },
  { label: "$2",   color: "#ffb800" },
  { label: "$5",   color: "#ec4899" },
  { label: "$10",  color: "#10b981" },
  { label: "$2",   color: "#ffb800" },
  { label: "$50",  color: "#ef4444" },
  { label: "$1",   color: "#7c3aed" },
  { label: "🎁",   color: "#3b82f6" },
];

export default function DtxWheelPage() {
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [lastSpin, setLastSpin] = useState<string | null>(null);
  const [prize, setPrize] = useState<{ type: string; amount: number } | null>(null);

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const today = new Date().toISOString().slice(0, 10);
      const { data } = await supabase
        .from("wheel_spins" as any)
        .select("spin_date,prize_type,prize_amount")
        .eq("user_id", auth.user.id)
        .eq("spin_date", today)
        .maybeSingle();
      if (data) {
        setLastSpin((data as any).spin_date);
        setPrize({ type: (data as any).prize_type, amount: Number((data as any).prize_amount) });
      }
    })();
  }, []);

  const spin = async () => {
    if (spinning || lastSpin) return;
    setSpinning(true);
    try {
      const { data, error } = await supabase.rpc("daily_wheel_spin" as any);
      if (error) throw error;
      const result = data as { prize_type: string; prize_amount: number };
      // pick a segment matching prize for animation
      const match = SEGMENTS.findIndex((s) =>
        result.prize_amount > 0 ? s.label === `$${result.prize_amount}` : s.label === "🎁"
      );
      const target = match >= 0 ? match : 0;
      const segAngle = 360 / SEGMENTS.length;
      const finalAngle = 360 * 6 + (360 - target * segAngle - segAngle / 2);
      setRotation(finalAngle);
      setTimeout(() => {
        setPrize({ type: result.prize_type, amount: Number(result.prize_amount) });
        setLastSpin(new Date().toISOString().slice(0, 10));
        if (result.prize_amount > 0) {
          toast.success(`🎉 You won $${result.prize_amount} ${result.prize_type.toUpperCase()}!`);
        } else {
          toast.success(`🎁 You won a bonus spin!`);
        }
        setSpinning(false);
      }, 4200);
    } catch (e: any) {
      setSpinning(false);
      if (e.message?.includes("already_spun_today")) {
        toast.error("You've already spun today — come back tomorrow!");
        setLastSpin(new Date().toISOString().slice(0, 10));
      } else if (e.message?.includes("auth")) {
        toast.error("Please log in to spin");
      } else {
        toast.error(e.message ?? "Spin failed");
      }
    }
  };

  return (
    <div className="min-h-screen bg-dtx-bg text-dtx-text">
      <header className="sticky top-0 z-20 bg-dtx-bg/85 backdrop-blur border-b border-dtx-border">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <Link to="/dtx" className="p-2 -ml-2 hover:bg-white/5 rounded-md">
            <ArrowLeft className="h-4 w-4 text-dtx-muted" />
          </Link>
          <h1 className="font-display text-lg font-bold flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-dtx-gold" /> Lucky Wheel
          </h1>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-8 text-center space-y-8">
        <p className="text-sm text-dtx-muted">One free spin every day. Win up to $50 USDT.</p>

        <div className="relative mx-auto" style={{ width: 320, height: 320 }}>
          <div
            className="absolute left-1/2 -top-2 -translate-x-1/2 z-10"
            style={{
              width: 0, height: 0,
              borderLeft: "14px solid transparent",
              borderRight: "14px solid transparent",
              borderTop: "22px solid hsl(var(--dtx-gold))",
              filter: "drop-shadow(0 0 8px hsl(var(--dtx-gold)))",
            }}
          />
          <div
            className="w-full h-full rounded-full border-4 border-dtx-gold shadow-[0_0_40px_-5px_hsl(var(--dtx-gold)/0.6)] overflow-hidden"
            style={{
              transform: `rotate(${rotation}deg)`,
              transition: spinning ? "transform 4s cubic-bezier(0.17, 0.67, 0.21, 0.99)" : "none",
              background: `conic-gradient(${SEGMENTS.map((s, i) => {
                const start = (i / SEGMENTS.length) * 360;
                const end = ((i + 1) / SEGMENTS.length) * 360;
                return `${s.color} ${start}deg ${end}deg`;
              }).join(", ")})`,
            }}
          >
            {SEGMENTS.map((s, i) => {
              const angle = (i / SEGMENTS.length) * 360 + (360 / SEGMENTS.length) / 2;
              return (
                <div
                  key={i}
                  className="absolute left-1/2 top-1/2 origin-bottom font-extrabold text-white text-lg drop-shadow"
                  style={{
                    transform: `translate(-50%, -100%) rotate(${angle}deg)`,
                    height: 140,
                    display: "flex",
                    alignItems: "flex-start",
                    paddingTop: 18,
                  }}
                >
                  {s.label}
                </div>
              );
            })}
          </div>
          <div className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-dtx-bg border-2 border-dtx-gold grid place-items-center font-extrabold text-dtx-gold">
            SPIN
          </div>
        </div>

        <button
          onClick={spin}
          disabled={spinning || !!lastSpin}
          className="w-full max-w-xs mx-auto py-4 rounded-2xl font-extrabold text-dtx-bg bg-gradient-to-r from-dtx-gold to-dtx-orange shadow-[0_8px_30px_-5px_hsl(var(--dtx-gold)/0.6)] disabled:opacity-50 disabled:cursor-not-allowed transition-transform active:scale-[0.97] flex items-center justify-center gap-2"
        >
          {spinning ? (<><Loader2 className="h-5 w-5 animate-spin" /> Spinning…</>)
            : lastSpin ? "Come back tomorrow"
            : "🎰 Spin Now"}
        </button>

        {prize && (
          <div className="rounded-2xl border border-dtx-gold/40 bg-white/[0.03] p-5 max-w-xs mx-auto">
            <p className="text-xs uppercase tracking-widest text-dtx-muted">Today's prize</p>
            <p className="text-3xl font-extrabold neon-text-gold mt-1">
              {prize.amount > 0 ? `$${prize.amount} USDT` : "🎁 Bonus Spin"}
            </p>
            {prize.amount > 0 && (
              <p className="text-xs text-dtx-muted mt-2">Credited to your wallet</p>
            )}
          </div>
        )}

        <p className="text-[11px] text-dtx-muted">
          Prizes: $1 (40%) · $2 (30%) · $5 (18%) · $10 (9%) · $50 (2%) · Bonus (1%)
        </p>
      </main>
    </div>
  );
}
