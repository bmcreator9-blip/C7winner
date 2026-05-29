import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { startPerfMonitor, subscribePerf } from "@/lib/perfMonitor";
import { quality, type QualitySnapshot, type QualityTier } from "@/lib/quality";

/**
 * Floating diagnostics HUD — only shown to admins.
 * Collapsed: small color-coded FPS pill.
 * Expanded (tap): tier, particleCap, gyroMaxPx, calm/paused state, last FPS,
 * plus quick buttons to force a tier for testing.
 */
export default function FpsBadge() {
  const [isAdmin, setIsAdmin] = useState(false);
  const [fps, setFps] = useState(0);
  const [q, setQ] = useState<QualitySnapshot>(() => quality.snapshot());
  const [open, setOpen] = useState<boolean>(() => {
    try { return localStorage.getItem("dev:hud-open") === "1"; } catch { return false; }
  });

  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase.rpc("has_role", { _user_id: user.id, _role: "admin" });
      if (mounted && data === true) setIsAdmin(true);
    })();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    startPerfMonitor();
    const unsubPerf = subscribePerf((s) => setFps(s.fps));
    const unsubQ = quality.subscribe(setQ);
    return () => { unsubPerf(); unsubQ(); };
  }, [isAdmin]);

  if (!isAdmin) return null;

  const tone = fps >= 50 ? "#10b981" : fps >= 30 ? "#f59e0b" : "#ef4444";
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try { localStorage.setItem("dev:hud-open", next ? "1" : "0"); } catch {}
  };
  const force = (t: QualityTier) => quality.setTier(t);

  const Row = ({ k, v, c }: { k: string; v: React.ReactNode; c?: string }) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
      <span style={{ opacity: 0.6 }}>{k}</span>
      <span style={{ color: c ?? "#e5e7eb", fontVariantNumeric: "tabular-nums" }}>{v}</span>
    </div>
  );

  return (
    <div
      style={{
        position: "fixed",
        right: 8,
        bottom: 8,
        zIndex: 9999,
        background: "rgba(0,0,0,0.75)",
        color: "#e5e7eb",
        fontFamily: "ui-monospace, SFMono-Regular, monospace",
        fontSize: 10,
        fontWeight: 600,
        borderRadius: 8,
        border: `1px solid ${tone}`,
        backdropFilter: "blur(6px)",
        letterSpacing: "0.04em",
        userSelect: "none",
        maxWidth: 220,
      }}
      aria-hidden
    >
      <button
        type="button"
        onClick={toggle}
        style={{
          all: "unset",
          cursor: "pointer",
          display: "block",
          padding: open ? "5px 8px" : "3px 7px",
          color: tone,
          fontWeight: 700,
          width: "100%",
          textAlign: "left",
          borderBottom: open ? "1px solid rgba(255,255,255,0.08)" : "none",
        }}
      >
        {fps} FPS · {q.tier.toUpperCase()}
        {q.calm && " · CALM"}
        {q.paused && " · ⏸"}
      </button>

      {open && (
        <div style={{ padding: "6px 8px", display: "grid", gap: 3 }}>
          <Row k="fps" v={fps} c={tone} />
          <Row
            k="tier"
            v={q.tier}
            c={q.tier === "high" ? "#10b981" : q.tier === "mid" ? "#f59e0b" : "#ef4444"}
          />
          <Row k="particleCap" v={q.particleCap} />
          <Row k="gyroMaxPx" v={`${q.gyroMaxPx}px`} />
          <Row k="particles" v={q.particles ? "on" : "off"} c={q.particles ? "#10b981" : "#6b7280"} />
          <Row k="parallax" v={q.parallax ? "on" : "off"} c={q.parallax ? "#10b981" : "#6b7280"} />
          <Row k="blur" v={q.blur ? "on" : "off"} c={q.blur ? "#10b981" : "#6b7280"} />
          <Row k="gyro" v={q.gyro ? "on" : "off"} c={q.gyro ? "#10b981" : "#6b7280"} />
          <Row k="calm" v={q.calm ? "yes" : "no"} c={q.calm ? "#f59e0b" : "#6b7280"} />
          <Row k="paused" v={q.paused ? "yes" : "no"} c={q.paused ? "#f59e0b" : "#6b7280"} />

          <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
            {(["high", "mid", "low"] as QualityTier[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => force(t)}
                style={{
                  all: "unset",
                  cursor: "pointer",
                  flex: 1,
                  textAlign: "center",
                  padding: "3px 0",
                  borderRadius: 4,
                  fontSize: 9,
                  fontWeight: 700,
                  background: q.tier === t ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.04)",
                  color: q.tier === t ? "#fff" : "#9ca3af",
                  border: "1px solid rgba(255,255,255,0.08)",
                }}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
