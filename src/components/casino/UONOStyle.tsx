import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Menu, Plus, Bell } from "lucide-react";
import { useDtxBalance } from "@/hooks/useDtxBalance";
import { useDtxStore } from "@/store/dtxStore";
import { GAMES as ALL_GAMES } from "@/config/games";
import UonoBottomNav from "@/components/casino/UonoBottomNav";

/* === UONO Lobby palette === */
const C = {
  bg: "#04100B", bg2: "#071C14", card: "#0B1F17",
  orange: "#3dd9a6", gold: "#ffcc00", cyan: "#3dd9a6",
  green: "#3dd9a6", purple: "#1fb97f",
  white: "#ffffff", grey: "#8888aa",
  border: "rgba(255,255,255,0.08)",
};

const TOP_TABS = ["Casino", "Sports", "Live", "VIP", "Promos"];
const CATEGORY_TABS = [
  { id: "hot",    icon: "🔥", label: "HOT" },
  { id: "crash",  icon: "✈️", label: "CRASH" },
  { id: "mines",  icon: "💣", label: "MINES" },
  { id: "slots",  icon: "🎰", label: "SLOTS" },
  { id: "cards",  icon: "🃏", label: "CARDS" },
  { id: "indian", icon: "🇮🇳", label: "INDIAN" },
  { id: "live",   icon: "📡", label: "LIVE" },
  { id: "sports", icon: "⚽", label: "SPORTS" },
];
const PROMO_SLIDES = [
  { title: "🎁 WELCOME BONUS",  sub: "100% up to $500 USDT",     cta: "Claim Now", to: "/dtx/promotions", icon: "🎰",
    bg: `linear-gradient(135deg, #1a0a00, #3dd9a622)`, border: C.orange },
  { title: "✈️ AVIATOR",          sub: "Win up to 1000x",          cta: "Play Now",  to: "/dtx/aviator",     icon: "✈️",
    bg: `linear-gradient(135deg, #0d0020, #1fb97f22)`, border: C.purple },
  { title: "👑 VIP CLUB",         sub: "Exclusive rewards daily",  cta: "Join VIP",  to: "/dtx/vip",         icon: "👑",
    bg: `linear-gradient(135deg, #1a1000, #ffcc0022)`, border: C.gold },
];
const FEATURES = [
  { icon: "🎫", label: "Promo Code",   to: "/dtx/promotions" },
  { icon: "🎟️", label: "Voucher",      to: "/dtx/promotions" },
  { icon: "🏆", label: "Tournament",   to: "/dtx/leaderboard" },
  { icon: "💰", label: "Jackpot",      to: "/dtx" },
  { icon: "🎡", label: "Lucky Wheel",  to: "/dtx/wheel" },
  { icon: "📋", label: "Task Center",  to: "/dtx/tasks" },
];
const POPULAR_IDS = ["aviator", "crash", "mines", "teen-patti", "wild-ape", "plinko", "wheel", "dragon-tiger", "gates-olympus"];
const WINNERS_SEED = [
  "User123 won $240 on Crash", "Rohit won ₹12,400 on Aviator", "Priya won $80 on Mines",
  "Karan won ₹5,600 on Teen Patti", "Aman won $1,200 on Wild Ape", "Neha won ₹3,200 on Wheel",
  "Sahil won $96 on Plinko", "Divya won ₹8,000 on Dragon Tiger",
];

export default function UONOStyle() {
  const navigate = useNavigate();
  useDtxBalance();
  const balance = useDtxStore((s) => s.balance);
  const [topTab, setTopTab] = useState("Casino");
  const [catTab, setCatTab] = useState("hot");
  const [slide, setSlide] = useState(0);
  const jackpot = 11194127;

  const popularGames = POPULAR_IDS
    .map(id => ALL_GAMES.find(g => g.id === id))
    .filter(Boolean) as typeof ALL_GAMES;

  const fmtINR = (n: number) =>
    "₹" + n.toLocaleString("en-IN");

  return (
    <div
      className="relative min-h-screen mx-auto"
      style={{
        maxWidth: 430, background: C.bg, color: C.white,
        fontFamily: "'Inter', system-ui, sans-serif",
        paddingBottom: 96,
      }}
    >
      <style>{`
        .uono-card:active { opacity: .82; }
        .uono-no-scrollbar::-webkit-scrollbar { display: none; }
        .uono-no-scrollbar { scrollbar-width: none; -ms-overflow-style: none; }
      `}</style>

      {/* HEADER */}
      <header
        className="sticky top-0 z-40"
        style={{
          background: "#04100B",
          borderBottom: `1px solid ${C.orange}33`,
        }}
      >
        {/* Row 1 */}
        <div className="flex items-center justify-between gap-2" style={{ padding: "12px 14px" }}>
          <button aria-label="Menu" onClick={() => navigate("/dtx/settings")}
            style={{ background: "none", border: "none", color: C.white, padding: 4, cursor: "pointer" }}>
            <Menu size={22} />
          </button>
          <div style={{
            fontSize: 18, fontWeight: 900, letterSpacing: 2,
            background: `linear-gradient(90deg, ${C.orange}, ${C.gold})`,
            WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
          }}>DREAMX</div>

          <div style={{
            display: "inline-flex", alignItems: "center", gap: 4,
            background: "rgba(255,204,0,0.1)", border: `1px solid ${C.gold}44`,
            borderRadius: 999, padding: "5px 10px",
            color: C.gold, fontSize: 11, fontWeight: 700, fontFamily: "'Space Mono', monospace",
          }}>
            💰 ${(balance ?? 0).toFixed(2)}
          </div>

          <button onClick={() => navigate("/dtx/deposit")}
            style={{
              background: `linear-gradient(135deg, ${C.orange}, ${C.gold})`,
              color: "#000", border: "none", borderRadius: 8,
              padding: "6px 10px", fontSize: 11, fontWeight: 800, cursor: "pointer",
              display: "inline-flex", alignItems: "center", gap: 3,
            }}>
            <Plus size={12} /> Deposit
          </button>

          <button aria-label="Bell" onClick={() => navigate("/dtx/notifications")}
            style={{ background: "none", border: "none", color: C.white, padding: 4, cursor: "pointer" }}>
            <Bell size={20} />
          </button>
        </div>

        {/* Row 2 - top tabs */}
        <div className="flex items-center gap-1 overflow-x-auto uono-no-scrollbar"
          style={{ padding: "0 14px 10px" }}>
          {TOP_TABS.map(t => {
            const act = topTab === t;
            return (
              <button key={t}
                onClick={() => {
                  setTopTab(t);
                  if (t === "Sports") navigate("/dtx/sports");
                  if (t === "VIP") navigate("/dtx/vip");
                  if (t === "Promos") navigate("/dtx/promotions");
                }}
                style={{
                  background: "none", border: "none", cursor: "pointer",
                  padding: "6px 10px", fontSize: 11, fontWeight: 800, letterSpacing: 1,
                  textTransform: "uppercase",
                  color: act ? C.orange : C.grey,
                  borderBottom: act ? `2px solid ${C.orange}` : "2px solid transparent",
                }}>{t}</button>
            );
          })}
        </div>
      </header>

      {/* HERO BANNER */}
      <div className="relative" style={{ height: 180, overflow: "hidden" }}>
        {(() => {
          const p = PROMO_SLIDES[slide];
          return (
            <div
              onClick={() => navigate(p.to)}
              style={{
                height: "100%", padding: "20px 18px",
                display: "flex", alignItems: "center", justifyContent: "space-between",
                background: p.bg, borderBottom: `1px solid ${p.border}33`,
                cursor: "pointer",
              }}
            >
              <div>
                <div style={{ fontSize: 14, fontWeight: 800, color: C.white, letterSpacing: 1 }}>{p.title}</div>
                <div style={{ fontSize: 18, fontWeight: 900, marginTop: 6, color: C.white }}>{p.sub}</div>
                <button style={{
                  marginTop: 10, background: C.white, color: "#000", border: "none",
                  borderRadius: 8, padding: "7px 14px", fontSize: 12, fontWeight: 800, cursor: "pointer",
                }}>{p.cta}</button>
              </div>
              <div style={{ fontSize: 72, opacity: 0.5 }}>{p.icon}</div>
            </div>
          );
        })()}

        {/* dots */}
        <div className="absolute" style={{ bottom: 8, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 6 }}>
          {PROMO_SLIDES.map((_, i) => (
            <span key={i}
              onClick={() => setSlide(i)}
              style={{
                width: i === slide ? 18 : 6, height: 6, borderRadius: 3,
                background: i === slide ? C.orange : "rgba(255,255,255,0.3)",
                cursor: "pointer",
              }} />
          ))}
        </div>
      </div>

      {/* CATEGORY TABS */}
      <div className="flex gap-2 overflow-x-auto uono-no-scrollbar" style={{ padding: "12px 12px 8px" }}>
        {CATEGORY_TABS.map(c => {
          const act = catTab === c.id;
          return (
            <button key={c.id} onClick={() => setCatTab(c.id)}
              style={{
                flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 6,
                padding: "8px 14px", borderRadius: 24, cursor: "pointer",
                background: act ? C.orange : "rgba(255,255,255,0.05)",
                color: act ? "#000" : C.grey,
                border: `1px solid ${act ? C.orange : "rgba(255,255,255,0.08)"}`,
                boxShadow: act ? `0 0 12px ${C.orange}55` : "none",
                fontSize: 11, fontWeight: 800, letterSpacing: 0.5, whiteSpace: "nowrap",
              }}>
              <span style={{ fontSize: 14 }}>{c.icon}</span>{c.label}
            </button>
          );
        })}
      </div>

      {/* JACKPOT COUNTER */}
      <div style={{
        margin: "10px 12px",
        background: `linear-gradient(135deg, #1a0800, #2a1000)`,
        border: `2px solid ${C.orange}44`, borderRadius: 14, padding: "14px 16px",
        boxShadow: `0 0 20px ${C.orange}22`, textAlign: "center",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10,
          fontSize: 12, fontWeight: 800, letterSpacing: 2, color: C.white }}>
          🔥 <span>JACKPOT LOTTO</span> 🔥
        </div>
        <div style={{
          fontSize: 32, fontWeight: 900, fontFamily: "'Space Mono', monospace",
          marginTop: 6,
          background: `linear-gradient(90deg, #ffee00, ${C.orange})`,
          WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
        }}>{fmtINR(jackpot)}</div>
        <div style={{ fontSize: 9, color: C.grey, marginTop: 4 }}>
          100% Random &amp; 100% Provably Fair
        </div>
      </div>

      {/* WINNERS TICKER */}
      <div className="overflow-hidden" style={{
        background: "rgba(255,255,255,0.03)",
        borderTop: "1px solid rgba(255,255,255,0.06)",
        borderBottom: "1px solid rgba(255,255,255,0.06)",
        padding: "6px 0", margin: "8px 0",
      }}>
        <div style={{ display: "flex", gap: 32, width: "max-content", whiteSpace: "nowrap" }}>
          {WINNERS_SEED.slice(0, 4).map((w, i) => (
            <span key={i} style={{ fontSize: 11, color: C.grey }}>
              <span style={{ color: C.orange, marginRight: 6 }}>●</span>{w}
            </span>
          ))}
        </div>
      </div>

      {/* POPULAR GAMES */}
      <div className="flex items-center justify-between" style={{ padding: "14px 14px 8px" }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: C.white, letterSpacing: 0.5 }}>
          🎮 POPULAR GAMES
        </div>
        <button onClick={() => navigate("/dtx/games")}
          style={{ background: "none", border: "none", color: C.orange, fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
          VIEW ALL ›
        </button>
      </div>

      <div className="grid" style={{ padding: "0 12px", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {popularGames.map(g => (
          <button
            key={g.id}
            onClick={() => navigate(g.route)}
            className="uono-card relative overflow-hidden"
            style={{
              background: `linear-gradient(145deg, ${C.card}, ${C.bg2})`,
              border: `1px solid ${g.color}33`,
              borderBottom: `2px solid ${g.color}`,
              borderRadius: 14, padding: "12px 8px 10px",
              textAlign: "center", cursor: "pointer", color: C.white,
              minHeight: 130,
            }}
          >
            {/* shine */}
            <div style={{
              position: "absolute", inset: 0, height: "50%",
              background: "linear-gradient(180deg, rgba(255,255,255,0.06), transparent)",
              pointerEvents: "none",
            }} />

            {/* badges */}
            {g.badge === "HOT" && (
              <div style={{
                position: "absolute", top: 6, left: 6,
                background: `linear-gradient(90deg, ${C.orange}, #ff3a5e)`,
                color: "#fff", fontSize: 7, fontWeight: 900, letterSpacing: 0.5,
                padding: "2px 5px", borderRadius: 4,
              }}>🔥 HOT</div>
            )}
            {g.badge === "LIVE" && (
              <div style={{
                position: "absolute", top: 6, left: 6, display: "inline-flex", alignItems: "center", gap: 3,
                background: `${C.green}22`, color: C.green, fontSize: 7, fontWeight: 900,
                padding: "2px 5px", borderRadius: 4, border: `1px solid ${C.green}66`,
              }}>
                <span style={{ width: 4, height: 4, borderRadius: 2, background: C.green }} />LIVE
              </div>
            )}
            {g.badge === "NEW" && (
              <div style={{
                position: "absolute", top: 6, left: 6,
                background: C.cyan, color: "#000", fontSize: 7, fontWeight: 900,
                padding: "2px 5px", borderRadius: 4,
              }}>NEW</div>
            )}

            <span style={{ position: "absolute", top: 6, right: 6, fontSize: 12, opacity: 0.7 }}>❤️</span>

            <div style={{ position: "relative", display: "flex", justifyContent: "center", marginTop: 10 }}>
              <div style={{
                width: 48, height: 48, borderRadius: 12,
                background: `${g.color}22`, border: `1px solid ${g.color}55`,
                display: "grid", placeItems: "center", fontSize: 26,
                boxShadow: `0 0 14px ${g.color}66`,
              }}>{g.icon}</div>
            </div>

            <div style={{ fontSize: 9, fontWeight: 800, marginTop: 8, color: C.white, lineHeight: 1.2 }}>
              {g.name}
            </div>
            <div style={{ fontSize: 7, color: C.orange, fontFamily: "'Space Mono', monospace", marginTop: 2 }}>
              👥 {g.players.toLocaleString()}
            </div>
          </button>
        ))}
      </div>

      {/* MINI CATEGORY SECTIONS */}
      <MiniSection title="✈️ FLIGHT GAMES" tab="flight"  ids={["aviator","crash","jetx"]} navigate={navigate} />
      <MiniSection title="🎰 HOT SLOTS"    tab="slots"   ids={["wild-ape","gates-olympus","sweet-bonanza"]} navigate={navigate} />
      <MiniSection title="🇮🇳 INDIAN GAMES" tab="indian"  ids={["teen-patti","andar-bahar","dragon-tiger"]} navigate={navigate} />
      <MiniSection title="👥 MULTIPLAYER"  tab="multi"   ids={["teen-patti","rummy","ludo"]} navigate={navigate} />
      <MiniSection title="🎯 SKILL GAMES"  tab="skill"   ids={["keno","hilo","dice"]} navigate={navigate} />
      <MiniSection title="🐟 FISHING"      tab="fishing" ids={["happy-fishing","ocean-king","fish-hunter"]} navigate={navigate} fishing />

      {/* FEATURES ROW */}
      <div style={{ padding: "20px 0 8px" }}>
        <div className="flex gap-4 overflow-x-auto uono-no-scrollbar" style={{ padding: "0 14px" }}>
          {FEATURES.map(f => (
            <button key={f.label} onClick={() => navigate(f.to)}
              style={{
                flexShrink: 0, background: "none", border: "none", cursor: "pointer",
                display: "flex", flexDirection: "column", alignItems: "center", gap: 6, width: 72,
              }}>
              <div style={{
                width: 60, height: 60, borderRadius: "50%",
                background: "rgba(255,107,53,0.1)", border: `1px solid ${C.orange}33`,
                display: "grid", placeItems: "center", fontSize: 24,
              }}>{f.icon}</div>
              <span style={{ fontSize: 10, color: C.grey, textAlign: "center", lineHeight: 1.2 }}>{f.label}</span>
            </button>
          ))}
        </div>
      </div>

      <UonoBottomNav />
    </div>
  );
}

/* === Mini Category Section (home page) === */
function MiniSection({ title, tab, ids, navigate, fishing }: {
  title: string;
  tab: string;
  ids: string[];
  navigate: (to: string) => void;
  fishing?: boolean;
}) {
  const games = ids.map(id => ALL_GAMES.find(g => g.id === id)).filter(Boolean) as typeof ALL_GAMES;
  if (games.length === 0) return null;
  return (
    <>
      <div className="flex items-center justify-between" style={{ padding: "18px 14px 8px" }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: C.white, letterSpacing: 0.5 }}>{title}</div>
        <button
          onClick={() => navigate(`/dtx/games?tab=${tab}`)}
          style={{ background: "none", border: "none", color: C.orange, fontSize: 11, fontWeight: 700, cursor: "pointer" }}
        >
          VIEW ALL ›
        </button>
      </div>
      <div className="grid" style={{ padding: "0 12px", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {games.map(g => {
          const bg = fishing
            ? `linear-gradient(160deg, #001a2d, #003355)`
            : `linear-gradient(145deg, ${C.card}, ${C.bg2})`;
          return (
            <button
              key={g.id}
              onClick={() => navigate(g.route)}
              className="uono-card relative overflow-hidden"
              style={{
                background: bg,
                border: `1px solid ${g.color}33`,
                borderBottom: `2px solid ${g.color}`,
                borderRadius: 14, padding: "12px 8px 10px",
                textAlign: "center", cursor: "pointer", color: C.white,
                minHeight: 120,
              }}
            >
              {g.badge === "HOT" && (
                <div style={{ position: "absolute", top: 6, left: 6,
                  background: `linear-gradient(90deg, ${C.orange}, #ff3a5e)`,
                  color: "#fff", fontSize: 7, fontWeight: 900, padding: "2px 5px", borderRadius: 4 }}>🔥 HOT</div>
              )}
              {g.badge === "LIVE" && (
                <div style={{ position: "absolute", top: 6, left: 6, display: "inline-flex", alignItems: "center", gap: 3,
                  background: `${C.green}22`, color: C.green, fontSize: 7, fontWeight: 900,
                  padding: "2px 5px", borderRadius: 4, border: `1px solid ${C.green}66` }}>
                  <span style={{ width: 4, height: 4, borderRadius: 2, background: C.green }} />LIVE
                </div>
              )}
              {g.badge === "NEW" && (
                <div style={{ position: "absolute", top: 6, left: 6,
                  background: C.cyan, color: "#000", fontSize: 7, fontWeight: 900,
                  padding: "2px 5px", borderRadius: 4 }}>NEW</div>
              )}

              <div style={{ position: "relative", display: "flex", justifyContent: "center", marginTop: 10 }}>
                <div style={{
                  width: 48, height: 48, borderRadius: 12,
                  background: `${g.color}22`, border: `1px solid ${g.color}55`,
                  display: "grid", placeItems: "center", fontSize: 26,
                  boxShadow: `0 0 14px ${g.color}66`,
                }}>{g.icon}</div>
              </div>
              <div style={{ fontSize: 10, fontWeight: 800, marginTop: 8, color: C.white, lineHeight: 1.2 }}>
                {g.name}
              </div>
              <div style={{ fontSize: 8, color: C.orange, fontFamily: "'Space Mono', monospace", marginTop: 2 }}>
                👥 {g.players.toLocaleString()}
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}
