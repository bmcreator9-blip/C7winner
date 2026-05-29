import { useState, useRef } from "react";
import { toast } from "sonner";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import { useDtxBalance } from "@/hooks/useDtxBalance";
import { useDtxStore } from "@/store/dtxStore";

export interface FishingTheme {
  name: string;
  icon: string;
  accent: string;        // primary accent
  accent2: string;       // secondary accent
  bg: string;            // full bg gradient
  themeId: string;       // passed to backend as game_params.theme (for history/debug)
}

interface Props {
  theme: FishingTheme;
}

type CatchResult = {
  fish: string;
  fish_name: string;
  fish_icon: string;
  multiplier: number;
  payout: number;
  isWin: boolean;
};

export default function FishingBase({ theme }: Props) {
  const { placeBet, loading } = useCasinoGame();
  useDtxBalance(); // subscribe to live balance updates
  const balance = useDtxStore((s) => s.balance);
  const [bet, setBet] = useState("1");
  const [casting, setCasting] = useState(false);
  const [last, setLast] = useState<CatchResult | null>(null);
  const [history, setHistory] = useState<CatchResult[]>([]);
  const inFlight = useRef(false);

  async function onCast() {
    if (inFlight.current || casting) return;
    const amt = parseFloat(bet);
    if (!amt || amt <= 0) return toast.error("Invalid bet amount");
    if (amt > balance) return toast.error("Insufficient balance");

    inFlight.current = true;
    setCasting(true);
    setLast(null);
    try {
      const res = await placeBet("fishing", amt, { theme: theme.themeId });
      // Net cast animation
      await new Promise((r) => setTimeout(r, 900));
      if (res?.success) {
        const r = res.result || {};
        const payout = Number(res.payout || 0);
        const item: CatchResult = {
          fish: r.fish, fish_name: r.fish_name, fish_icon: r.fish_icon,
          multiplier: Number(res.multiplier || 0), payout, isWin: !!res.is_win,
        };
        setLast(item);
        setHistory((h) => [item, ...h].slice(0, 8));
        if (item.isWin) {
          toast.success(`Caught ${item.fish_name}! +${payout.toFixed(2)} USDT`);
        } else {
          toast.info(`${item.fish_name} got away…`);
        }
      } else {
        toast.error(res?.error || "Cast failed");
      }
    } catch (e: any) {
      toast.error(e.message || "Cast failed");
    } finally {
      inFlight.current = false;
      setCasting(false);
    }
  }

  const stepBet = (mult: number) => setBet((b) => (Math.max(0.1, parseFloat(b || "1") * mult)).toFixed(2));

  return (
    <div style={{
      minHeight: "100vh", background: theme.bg, color: "#fff",
      paddingBottom: 100,
    }}>
      {/* Header */}
      <header style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "14px 16px", borderBottom: `1px solid ${theme.accent}33`,
        background: "rgba(0,0,0,0.25)", backdropFilter: "blur(8px)",
        position: "sticky", top: 0, zIndex: 10,
      }}>
        <a href="/dtx/games" style={{ color: "#fff", textDecoration: "none", fontSize: 22 }}>←</a>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 22 }}>{theme.icon}</span>
          <span style={{ fontWeight: 900, letterSpacing: 1, fontSize: 16 }}>{theme.name}</span>
        </div>
        <div style={{
          padding: "6px 12px", borderRadius: 20, background: `${theme.accent}22`,
          border: `1px solid ${theme.accent}55`, fontSize: 13, fontWeight: 700,
          fontFamily: "Space Mono, monospace",
        }}>
          ${balance.toFixed(2)}
        </div>
      </header>

      {/* Ocean scene */}
      <div style={{
        position: "relative", height: 360, margin: "16px",
        borderRadius: 18, overflow: "hidden",
        background: `linear-gradient(180deg, ${theme.accent}22 0%, ${theme.accent2}33 100%)`,
        border: `1px solid ${theme.accent}44`,
      }}>
        {/* Drifting fish */}
        {["🐟","🐠","🐡","🦑","🦐","🐙"].map((f, i) => (
          <div key={i} style={{
            position: "absolute", fontSize: 28,
            top: `${10 + i * 14}%`, left: "-10%",
            animation: `swim ${8 + i * 2}s linear infinite`,
            animationDelay: `${i * 1.2}s`,
            filter: "drop-shadow(0 2px 6px rgba(0,0,0,0.4))",
          }}>{f}</div>
        ))}

        {/* Cast line / net */}
        {casting && (
          <div style={{
            position: "absolute", top: 0, left: "50%", transform: "translateX(-50%)",
            fontSize: 64, animation: "drop 0.9s ease-in",
          }}>🎣</div>
        )}

        {/* Catch reveal */}
        {last && !casting && (
          <div style={{
            position: "absolute", inset: 0, display: "flex",
            flexDirection: "column", alignItems: "center", justifyContent: "center",
            background: "rgba(0,0,0,0.45)",
            animation: "popIn 0.5s ease-out",
          }}>
            <div style={{
              fontSize: 90,
              filter: `drop-shadow(0 0 20px ${last.isWin ? theme.accent : "#666"})`,
            }}>{last.fish_icon}</div>
            <div style={{ fontSize: 22, fontWeight: 900, marginTop: 8, letterSpacing: 1 }}>
              {last.fish_name}
            </div>
            <div style={{
              fontSize: 28, fontWeight: 900, marginTop: 6,
              color: last.isWin ? theme.accent : "#888",
              fontFamily: "Space Mono, monospace",
            }}>
              {last.multiplier.toFixed(2)}x
            </div>
            {last.isWin && (
              <div style={{ fontSize: 16, marginTop: 4, color: "#ffcc00", fontWeight: 800 }}>
                +${last.payout.toFixed(2)}
              </div>
            )}
          </div>
        )}

        <style>{`
          @keyframes swim {
            0% { transform: translateX(0) scaleX(1); }
            100% { transform: translateX(calc(100vw + 100px)) scaleX(1); }
          }
          @keyframes drop {
            0% { top: -10%; opacity: 0; }
            70% { top: 60%; opacity: 1; }
            100% { top: 50%; opacity: 1; }
          }
          @keyframes popIn {
            0% { transform: scale(0.5); opacity: 0; }
            100% { transform: scale(1); opacity: 1; }
          }
        `}</style>
      </div>

      {/* Bet panel */}
      <div style={{ padding: "0 16px" }}>
        <div style={{
          background: "rgba(0,0,0,0.35)", borderRadius: 14,
          border: `1px solid ${theme.accent}33`, padding: 14,
        }}>
          <div style={{ fontSize: 11, color: "#aaa", marginBottom: 6, letterSpacing: 1 }}>BET AMOUNT</div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input
              type="number" min="0.1" step="0.1" value={bet}
              onChange={(e) => setBet(e.target.value)}
              style={{
                flex: 1, padding: "12px 14px", borderRadius: 10, border: "1px solid #333",
                background: "rgba(0,0,0,0.4)", color: "#fff", fontSize: 18, fontWeight: 700,
                fontFamily: "Space Mono, monospace",
              }}
            />
            <button onClick={() => stepBet(0.5)} style={btnSm}>½</button>
            <button onClick={() => stepBet(2)} style={btnSm}>2×</button>
          </div>

          <button
            onClick={onCast}
            disabled={casting || loading}
            style={{
              width: "100%", marginTop: 14, padding: "16px 20px",
              borderRadius: 12, border: "none", cursor: casting ? "wait" : "pointer",
              background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})`,
              color: "#001018", fontWeight: 900, fontSize: 16, letterSpacing: 2,
              boxShadow: `0 8px 24px ${theme.accent}55`,
              opacity: casting ? 0.7 : 1,
            }}
          >
            {casting ? "🎣 CASTING…" : `🎣 CAST NET — ${bet} USDT`}
          </button>

          <div style={{
            marginTop: 12, fontSize: 11, color: "#aaa", textAlign: "center", lineHeight: 1.6,
          }}>
            🐟 1.5x · 🐠 3x · 🗡️ 8x · 🦈 20x · 🐉 50x
          </div>
        </div>

        {/* History */}
        {history.length > 0 && (
          <div style={{
            marginTop: 14, display: "flex", gap: 6, overflowX: "auto",
            padding: "8px 2px",
          }}>
            {history.map((h, i) => (
              <div key={i} title={`${h.fish_name} • ${h.multiplier}x`} style={{
                flexShrink: 0, width: 48, height: 48, borderRadius: 10,
                display: "flex", alignItems: "center", justifyContent: "center",
                background: h.isWin ? `${theme.accent}22` : "rgba(255,255,255,0.05)",
                border: `1px solid ${h.isWin ? theme.accent : "#333"}`,
                fontSize: 22,
              }}>{h.fish_icon}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const btnSm: React.CSSProperties = {
  padding: "10px 14px", borderRadius: 10, border: "1px solid #333",
  background: "rgba(255,255,255,0.05)", color: "#fff", fontWeight: 700, cursor: "pointer",
};
