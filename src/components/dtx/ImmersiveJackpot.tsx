import { useEffect, useRef, useState } from "react";
import { useDeviceCapability } from "@/hooks/useDeviceCapability";
import { supabase } from "@/integrations/supabase/client";
import { useDisplayCurrency } from "@/components/dtx/festive/currency";

/**
 * Phase 7 — Immersive Jackpot Counter
 * - Live increment every 200ms (cosmetic ticker)
 * - Smooth eased number count between values (no jumpy digits)
 * - Gold gradient text with multi-layer glow
 * - Floating 🔥 flames on both sides
 * - Premium Space Mono digits + Syne label
 *
 * Reduced motion: when prefers-reduced-motion is set (or low-end device),
 * the count snaps to target instantly and the flame float is paused.
 */
export default function ImmersiveJackpot({
  initial = 124350,
  jackpotId = "mega",
}: { initial?: number; jackpotId?: string; currency?: string }) {
  const { reduceMotion, lowEnd } = useDeviceCapability();
  const calm = reduceMotion || lowEnd;
  const { currency: displayCurrency } = useDisplayCurrency();
  const isINR = displayCurrency === "INR";
  const symbol = isINR ? "₹" : "$";
  const fxMultiplier = isINR ? 10 : 1;

  const [target, setTarget] = useState<number>(initial);
  const [display, setDisplay] = useState<number>(initial);
  const raf = useRef<number | null>(null);

  // Fetch initial + realtime subscription to jackpots table
  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data } = await supabase
        .from("jackpots")
        .select("amount")
        .eq("id", jackpotId)
        .maybeSingle();
      if (mounted && data?.amount != null) setTarget(Number(data.amount));
    })();
    const ch = supabase
      .channel(`jackpot-${jackpotId}`)
      .on("postgres_changes",
        { event: "*", schema: "public", table: "jackpots", filter: `id=eq.${jackpotId}` },
        (payload: any) => {
          const amt = payload.new?.amount;
          if (amt != null) setTarget(Number(amt));
        })
      .subscribe();
    return () => { mounted = false; supabase.removeChannel(ch); };
  }, [jackpotId]);

  // Cosmetic ticker between real-time updates
  useEffect(() => {
    const t = window.setInterval(() => {
      setTarget((v) => v + Math.random() * 0.25 + 0.05);
    }, calm ? 1500 : 400);
    return () => window.clearInterval(t);
  }, [calm]);

  // Smooth ease-out count between display → target.
  // When calm, snap directly without rAF easing.
  useEffect(() => {
    if (calm) { setDisplay(target); return; }

    const start = display;
    const end = target;
    const diff = end - start;
    if (diff === 0) return;
    const duration = 800;
    const startTime = performance.now();

    const animate = (now: number) => {
      const elapsed = now - startTime;
      const p = Math.min(elapsed / duration, 1);
      const ease = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(start + diff * ease));
      if (p < 1) raf.current = requestAnimationFrame(animate);
    };
    raf.current = requestAnimationFrame(animate);
    return () => { if (raf.current) cancelAnimationFrame(raf.current); };
    // intentionally only react to target / calm changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, calm]);


  return (
    <div
      style={{
        margin: "12px 12px 0",
        borderRadius: 20,
        padding: "16px 18px",
        position: "relative",
        overflow: "hidden",
        background:
          "linear-gradient(135deg, #0a3d1a 0%, #00802B 45%, #ffb800 100%)",
        boxShadow:
          "0 14px 44px rgba(0,255,136,0.35), 0 0 60px rgba(255,184,0,0.25), inset 0 0 30px rgba(0,0,0,0.4)",
        border: "1.5px solid rgba(255,204,0,0.45)",
      }}
    >
      {/* Sheen highlight */}
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(circle at 80% 20%, rgba(255,255,255,0.28), transparent 55%)",
          pointerEvents: "none",
        }}
      />

      {/* Floating flames — left + right */}
      <span
        aria-hidden
        style={{
          position: "absolute",
          left: 8, top: "50%",
          transform: "translateY(-50%)",
          fontSize: 30,
          filter: "drop-shadow(0 0 12px #ff8800) drop-shadow(0 0 4px #ffcc00)",
          animation: calm ? "none" : "immFloat 2.4s ease-in-out infinite",
          pointerEvents: "none",
        }}
      >🔥</span>
      <span
        aria-hidden
        style={{
          position: "absolute",
          right: 8, top: "50%",
          transform: "translateY(-50%)",
          fontSize: 30,
          filter: "drop-shadow(0 0 12px #ff8800) drop-shadow(0 0 4px #ffcc00)",
          animation: calm ? "none" : "immFloat 2.4s ease-in-out infinite",
          animationDelay: "1.2s",
          pointerEvents: "none",
        }}
      >🔥</span>

      {/* Crown */}
      <div
        aria-hidden
        style={{
          position: "absolute", top: 8, right: 44,
          fontSize: 22, filter: "drop-shadow(0 0 8px #fff)",
        }}
      >👑</div>

      <div style={{ position: "relative", textAlign: "center", padding: "0 36px" }}>
        <div
          style={{
            fontSize: 11, fontWeight: 900, letterSpacing: 3,
            color: "#ffb800",
            fontFamily: "'Syne','Inter',sans-serif",
            textShadow:
              "0 0 10px #ffb800, 0 0 22px rgba(255,184,0,0.55), 0 1px 0 #000",
          }}
        >
          🏆 JACKPOT LOTTO
        </div>

        <div
          style={{
            marginTop: 4,
            fontSize: 36,
            fontWeight: 900,
            letterSpacing: -1,
            lineHeight: 1.05,
            fontFamily: "'Space Mono',monospace",
            // Gold gradient text
            background:
              "linear-gradient(180deg, #fff7c2 0%, #ffd75e 35%, #ffb800 65%, #ff8800 100%)",
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            color: "transparent",
            WebkitTextFillColor: "transparent",
            // Multi-layer glow via drop-shadow (works through transparent text)
            filter:
              "drop-shadow(0 0 12px rgba(255,204,0,0.85)) drop-shadow(0 0 28px rgba(255,136,0,0.45)) drop-shadow(0 2px 0 rgba(0,0,0,0.5))",
          }}
        >
          {symbol}{Math.round(display * fxMultiplier).toLocaleString(isINR ? "en-IN" : "en-US")}
        </div>

        <div
          style={{
            marginTop: 6,
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: 1.2,
            color: "rgba(255,255,255,0.95)",
            textShadow: "0 1px 0 rgba(0,0,0,0.45)",
          }}
        >
          100% Random &amp; 100% Provably Fair
        </div>
      </div>
    </div>
  );
}
