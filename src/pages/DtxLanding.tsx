import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { getPostAuthRoute } from "@/lib/postAuthRoute";
import DtxButton from "@/components/ui/DtxButton";


/* === Emerald Vault Landing palette === */
const C = {
  bg: "#04100B", bg2: "#071C14", card: "#0B1F17",
  orange: "#ff8d2a", gold: "#ffcc00", cyan: "#3dd9a6",
  green: "#3dd9a6", purple: "#1fb97f",
  white: "#F2FFF8", grey: "#7a8c83",
};

const ORBIT_ICONS = ["✈️", "💣", "🎰", "🎴", "🐒", "⚡"];
const SCROLL_CATS = [
  { icon: "🎰", label: "Slots" }, { icon: "✈️", label: "Crash" }, { icon: "🃏", label: "Skill" },
  { icon: "👥", label: "Multi" }, { icon: "⚔️", label: "Fight" }, { icon: "🐟", label: "Fish" },
];
const STATS = [
  { icon: "👥", value: "10,000+", label: "Players" },
  { icon: "🎮", value: "50+", label: "Games" },
  { icon: "💰", value: "Instant", label: "Payouts" },
];
const SOCIALS = ["📘", "📸", "▶️", "🐦", "💬", "📱"];

/* Animated particle field */
function Particles() {
  const dots = Array.from({ length: 30 }, (_, i) => {
    const colors = [C.orange, C.gold, C.cyan];
    return {
      id: i,
      color: colors[i % 3],
      left: Math.random() * 100,
      top: Math.random() * 100,
      size: 2 + Math.random() * 3,
      delay: Math.random() * 10,
      dur: 12 + Math.random() * 14,
    };
  });
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {dots.map(d => (
        <span
          key={d.id}
          style={{
            position: "absolute", left: `${d.left}%`, top: `${d.top}%`,
            width: d.size, height: d.size, borderRadius: "50%",
            background: d.color, boxShadow: `0 0 ${d.size * 3}px ${d.color}`,
            opacity: 0.7,
            animation: `uono-drift ${d.dur}s ease-in-out ${d.delay}s infinite`,
          }}
        />
      ))}
    </div>
  );
}

export default function DtxLanding() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) {
        const route = await getPostAuthRoute();
        navigate(route, { replace: true });
      } else setChecking(false);
    });
  }, [navigate]);

  if (checking) return <div className="min-h-screen" style={{ background: C.bg }} />;

  return (
    <div
      className="min-h-screen w-full relative overflow-x-hidden"
      style={{
        background: `linear-gradient(135deg, ${C.bg} 0%, ${C.bg2} 50%, ${C.bg} 100%)`,
        color: C.white, fontFamily: "'Inter', system-ui, sans-serif",
      }}
    >
      <style>{`
        @keyframes uono-drift {
          0%, 100% { transform: translate(0,0); opacity: 0.3; }
          50% { transform: translate(20px,-40px); opacity: 0.9; }
        }
        @keyframes uono-orbit {
          from { transform: rotate(0deg) translateX(120px) rotate(0deg); }
          to   { transform: rotate(360deg) translateX(120px) rotate(-360deg); }
        }
        @keyframes uono-marquee {
          from { transform: translateX(0); }
          to   { transform: translateX(-50%); }
        }
        @keyframes uono-logo-glow {
          0%,100% { filter: drop-shadow(0 0 12px ${C.orange}66); }
          50%     { filter: drop-shadow(0 0 24px ${C.gold}99); }
        }
      `}</style>

      <Particles />

      {/* HERO */}
      <section className="relative z-10 flex flex-col items-center justify-center text-center px-5"
        style={{ minHeight: "100vh", paddingTop: 60, paddingBottom: 40 }}>

        {/* Orbiting icons */}
        <div className="relative pointer-events-none" style={{ width: 0, height: 0 }}>
          {ORBIT_ICONS.map((ic, i) => (
            <span key={i}
              style={{
                position: "absolute", left: 0, top: 0,
                transform: `translate(-50%,-50%)`,
                fontSize: 28, opacity: 0.55,
                animation: `uono-orbit ${14 + i * 2}s linear ${i * -2}s infinite`,
                filter: `drop-shadow(0 0 8px ${[C.orange, C.gold, C.cyan, C.purple, C.green, C.orange][i]})`,
              }}
            >{ic}</span>
          ))}
        </div>

        {/* Logo */}
        <h1
          style={{
            fontSize: 48, fontWeight: 900, letterSpacing: 4, marginTop: 80,
            background: `linear-gradient(90deg, ${C.orange}, ${C.gold})`,
            WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
            backgroundClip: "text",
            animation: "uono-logo-glow 3s ease-in-out infinite",
          }}
        >
          DREAMX
        </h1>

        <h2 style={{ fontSize: 24, fontWeight: 800, marginTop: 16, color: C.white }}>
          Play. Win. Repeat.
        </h2>
        <p style={{ fontSize: 14, color: C.grey, marginTop: 8 }}>
          India's #1 Crypto Casino
        </p>

        {/* Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-3" style={{ marginTop: 28 }}>
          <DtxButton variant="primary" size="lg" onClick={() => navigate("/login")}>
            🎮 Play Now
          </DtxButton>
        </div>


        {/* Stats */}
        <div className="flex flex-wrap items-center justify-center gap-5" style={{ marginTop: 40 }}>
          {STATS.map(s => (
            <div key={s.label} className="flex items-center gap-2"
              style={{ background: "rgba(255,255,255,0.04)", borderRadius: 12, padding: "10px 16px",
                border: "1px solid rgba(255,255,255,0.08)" }}>
              <span style={{ fontSize: 18 }}>{s.icon}</span>
              <div style={{ textAlign: "left" }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: C.gold, fontFamily: "'Space Mono', monospace" }}>{s.value}</div>
                <div style={{ fontSize: 10, color: C.grey, letterSpacing: 1, textTransform: "uppercase" }}>{s.label}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Category infinite scroll */}
      <section className="relative z-10 overflow-hidden" style={{ padding: "20px 0", borderTop: `1px solid rgba(255,255,255,0.06)`, borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
        <div style={{ display: "flex", gap: 14, width: "max-content", animation: "uono-marquee 28s linear infinite" }}>
          {[...SCROLL_CATS, ...SCROLL_CATS, ...SCROLL_CATS].map((c, i) => (
            <div key={i}
              style={{
                display: "inline-flex", alignItems: "center", gap: 8,
                padding: "10px 18px", borderRadius: 999,
                background: "rgba(255,107,53,0.08)",
                border: `1px solid ${C.orange}33`,
                boxShadow: `0 0 14px ${C.orange}22`,
                whiteSpace: "nowrap", color: C.white, fontSize: 13, fontWeight: 700,
              }}
            >
              <span style={{ fontSize: 18 }}>{c.icon}</span>{c.label}
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 text-center" style={{ padding: "32px 20px 40px" }}>
        <div className="flex items-center justify-center gap-3" style={{ marginBottom: 14 }}>
          {SOCIALS.map((s, i) => (
            <span key={i}
              style={{
                width: 40, height: 40, borderRadius: "50%",
                background: "rgba(255,255,255,0.05)",
                border: "1px solid rgba(255,255,255,0.08)",
                display: "inline-flex", alignItems: "center", justifyContent: "center",
                fontSize: 18, cursor: "pointer",
              }}>{s}</span>
          ))}
        </div>
        <p style={{ fontSize: 11, color: C.grey }}>© 2026 DreamX Casino · 18+ Play responsibly</p>
      </footer>
    </div>
  );
}
