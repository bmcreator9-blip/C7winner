import { useEffect, useMemo, useRef, useState, CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowLeft,
  ChevronDown,
  Bot,
} from "lucide-react";
import { useCasinoGame } from "@/hooks/useCasinoGame";
import { supabase } from "@/integrations/supabase/client";
import UonoBottomNav from "@/components/casino/UonoBottomNav";
import { useDtxStore } from "@/store/dtxStore";
import { playBetPlaced, playWin, playBigWin, playCrashBoom } from "@/lib/sounds";

/* ------------------------------------------------------------------ */
/* THEMES                                                              */
/* ------------------------------------------------------------------ */

export type BgKind = "clouds" | "stars" | "speedlines" | "galaxy" | "gears" | "none";

export interface CrashTheme {
  name: string;
  icon: string;
  color: string;
  bg: string;
  multColor: string;
  bgElements: BgKind;
  charAnim: string; // keyframes name
}

export const CRASH_THEMES: Record<string, CrashTheme> = {
  aviator:     { name: "AVIATOR",    icon: "✈️", color: "#ff4444", bg: "linear-gradient(180deg,#1a0000,#0d0808,#060a04)", multColor: "#ff4444", bgElements: "clouds",     charAnim: "charFloat 1.5s ease-in-out infinite" },
  "aviator-2": { name: "AVIATOR II", icon: "🛩️", color: "#0099ff", bg: "linear-gradient(180deg,#000d1a,#001020,#060a04)", multColor: "#0099ff", bgElements: "stars",      charAnim: "charFloat 2s ease-in-out infinite" },
  jetx:        { name: "JET X",      icon: "🚀", color: "#ff6600", bg: "linear-gradient(180deg,#1a0500,#200800,#060a04)", multColor: "#ff6600", bgElements: "speedlines", charAnim: "jetFly 1.2s ease-in-out infinite" },
  aviatrix:    { name: "AVIATRIX",   icon: "🛸", color: "#1fb97f", bg: "linear-gradient(180deg,#050010,#0d0020,#060a04)", multColor: "#aa77ff", bgElements: "galaxy",     charAnim: "ufoFloat 2s ease-in-out infinite" },
  canado:      { name: "CANADO",     icon: "🎈", color: "#ff6644", bg: "linear-gradient(180deg,#001a2d,#002233,#060a04)", multColor: "#ff9966", bgElements: "clouds",     charAnim: "balloonBob 2.4s ease-in-out infinite" },
  zeppelin:    { name: "ZEPPELIN",   icon: "🚁", color: "#ffcc00", bg: "linear-gradient(180deg,#1a1200,#201800,#060a04)", multColor: "#ffcc00", bgElements: "gears",      charAnim: "zepFly 3s ease-in-out infinite" },
  crash:       { name: "CRASH",      icon: "💥", color: "#ff6600", bg: "linear-gradient(180deg,#1a0800,#0f0500,#060a04)", multColor: "#ff6600", bgElements: "speedlines", charAnim: "charFloat 1.5s ease-in-out infinite" },
  "cricket-x": { name: "CRICKET X",  icon: "🏏", color: "#3dd9a6", bg: "linear-gradient(180deg,#001a0a,#001f0d,#060a04)", multColor: "#3dd9a6", bgElements: "speedlines", charAnim: "jetFly 1.4s ease-in-out infinite" },
};

const KEYFRAMES = `
@keyframes charFloat { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-10px) } }
@keyframes ufoFloat { 0%,100% { transform: translateY(0) rotate(0deg) } 50% { transform: translateY(-15px) rotate(5deg) } }
@keyframes balloonBob { 0%,100% { transform: translateY(0) rotate(-3deg) } 50% { transform: translateY(-15px) rotate(3deg) } }
@keyframes jetFly { 0%,100% { transform: translate(0,0) rotate(-45deg) } 50% { transform: translate(20px,-20px) rotate(-50deg) } }
@keyframes zepFly { 0%,100% { transform: translate(0,0) } 50% { transform: translate(15px,-10px) } }
@keyframes cbCloudDrift { from { transform: translateX(120%) } to { transform: translateX(-120%) } }
@keyframes cbSpeedLine { from { transform: translateX(100%) } to { transform: translateX(-200%) } }
@keyframes cbTwinkle { from { opacity: 0.2 } to { opacity: 1 } }
@keyframes cbGearTurn { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }
@keyframes cbShake { 0%,100% { transform: translateX(0) } 25% { transform: translateX(-6px) } 75% { transform: translateX(6px) } }
@keyframes cbFlash { from { opacity: 0.6 } to { opacity: 0 } }
@keyframes cbPopIn { from { transform: scale(0.5); opacity: 0 } to { transform: scale(1); opacity: 1 } }
@keyframes cbPulseBtn { 0%,100% { box-shadow: 0 0 0 0 rgba(255,136,0,0.5) } 50% { box-shadow: 0 0 0 14px rgba(255,136,0,0) } }
@keyframes cbBeam { from { opacity: 0.2 } to { opacity: 0.6 } }
`;

/* ------------------------------------------------------------------ */
/* BG ELEMENT LAYERS                                                   */
/* ------------------------------------------------------------------ */

function BgLayer({ theme }: { theme: CrashTheme }) {
  const { bgElements, color } = theme;
  const stars = useMemoStars(30);
  if (bgElements === "none") return null;

  if (bgElements === "clouds") {
    return (
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              top: `${15 + i * 25}%`,
              fontSize: 38 + i * 10,
              opacity: 0.08 + i * 0.02,
              animation: `cbCloudDrift ${7 + i * 2}s linear infinite`,
              animationDelay: `${-i * 3}s`,
              filter: "blur(0.5px)",
            }}
          >
            ☁️
          </div>
        ))}
      </div>
    );
  }

  if (bgElements === "stars") {
    const starList = stars.slice(0, 25);
    return (
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {starList.map((s, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              top: `${s.top}%`,
              left: `${s.left}%`,
              width: s.size,
              height: s.size,
              borderRadius: "50%",
              background: i % 4 === 0 ? "#aa77ff" : "#fff",
              boxShadow: `0 0 ${s.size * 2}px currentColor`,
              color: i % 4 === 0 ? "#aa77ff" : "#fff",
              animation: `cbTwinkle ${s.dur}s infinite alternate`,
              animationDelay: `${s.delay}s`,
            }}
          />
        ))}
      </div>
    );
  }

  if (bgElements === "speedlines") {
    return (
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              top: `${10 + i * 15}%`,
              left: 0,
              right: 0,
              height: 2,
              background: `linear-gradient(90deg, transparent, ${color}aa, transparent)`,
              animation: `cbSpeedLine ${0.4 + (i % 3) * 0.1}s linear infinite`,
              animationDelay: `${-i * 0.15}s`,
              opacity: 0.5,
            }}
          />
        ))}
      </div>
    );
  }

  if (bgElements === "galaxy") {
    return (
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "radial-gradient(ellipse at 60% 40%, rgba(136,85,255,0.18), transparent 60%), radial-gradient(ellipse at 30% 70%, rgba(0,153,255,0.12), transparent 60%)",
          }}
        />
        {stars.map((s, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              top: `${s.top}%`,
              left: `${s.left}%`,
              width: s.size,
              height: s.size,
              borderRadius: "50%",
              background: "#fff",
              animation: `cbTwinkle ${s.dur}s infinite alternate`,
              animationDelay: `${s.delay}s`,
            }}
          />
        ))}
        <div
          style={{
            position: "absolute",
            top: "20%",
            left: "55%",
            width: 0,
            height: 0,
            borderLeft: "40px solid transparent",
            borderRight: "40px solid transparent",
            borderTop: `120px solid ${color}33`,
            filter: "blur(6px)",
            animation: "cbBeam 2s alternate infinite",
          }}
        />
      </div>
    );
  }

  if (bgElements === "gears") {
    return (
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {[
          { top: "15%", left: "10%", size: 52, dur: 6 },
          { top: "55%", left: "78%", size: 70, dur: 8 },
        ].map((g, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              top: g.top,
              left: g.left,
              fontSize: g.size,
              opacity: 0.06,
              animation: `cbGearTurn ${g.dur}s linear infinite`,
            }}
          >
            ⚙️
          </div>
        ))}
      </div>
    );
  }

  return null;
}

function useMemoStars(n: number) {
  return useMemo(
    () =>
      Array.from({ length: n }).map(() => ({
        top: Math.random() * 100,
        left: Math.random() * 100,
        size: 1.5 + Math.random() * 1.5,
        dur: 1 + Math.random() * 2,
        delay: Math.random() * 2,
      })),
    [n]
  );
}

/* ------------------------------------------------------------------ */
/* MAIN                                                                */
/* ------------------------------------------------------------------ */

type Phase = "waiting" | "flying" | "crashed" | "cashed";

const CHIPS = [1, 5, 10, 25, 100];

interface Props {
  gameId: string;
}

export default function CrashBase({ gameId }: Props) {
  const navigate = useNavigate();
  const theme = CRASH_THEMES[gameId] ?? CRASH_THEMES.crash;
  const { placeBet, loading, fetchBalance } = useCasinoGame();
  const balance = useDtxStore((s) => s.balance);

  const [phase, setPhase] = useState<Phase>("waiting");
  const [mult, setMult] = useState(1);
  const [bet, setBet] = useState("1");
  const [autoCashout, setAutoCashout] = useState("2.00");
  const [activeBet, setActiveBet] = useState<number | null>(null);
  const [history, setHistory] = useState<number[]>([2.34, 1.12, 5.67, 1.45, 8.91, 1.02, 3.21, 1.78]);
  const [charPos, setCharPos] = useState({ x: 8, y: 78 });
  const [showResult, setShowResult] = useState<{ type: "win" | "loss"; amount: number; mult: number } | null>(null);
  const [autoOpen, setAutoOpen] = useState(false);
  const [shake, setShake] = useState(false);

  const crashAtRef = useRef(1.2 + Math.random() * 9);
  const settledRef = useRef(false);
  const lastBetResRef = useRef<any>(null);
  const mountedRef = useRef(true);
  const pendingTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const inFlightRef = useRef(false);

  // Track every setTimeout so we can clear them on unmount.
  const safeTimeout = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      pendingTimersRef.current.delete(id);
      if (mountedRef.current) fn();
    }, ms);
    pendingTimersRef.current.add(id);
    return id;
  };

  useEffect(() => {
    mountedRef.current = true;
    fetchBalance();
    return () => {
      mountedRef.current = false;
      pendingTimersRef.current.forEach(clearTimeout);
      pendingTimersRef.current.clear();
    };
  }, [fetchBalance]);

  /* Round lifecycle -------------------------------------------------- */
  useEffect(() => {
    if (phase !== "waiting") return;
    const t = setTimeout(() => {
      crashAtRef.current = 1.2 + Math.random() * 9;
      settledRef.current = false;
      setMult(1);
      setCharPos({ x: 8, y: 78 });
      setShowResult(null);
      setPhase("flying");
    }, 3000);
    return () => clearTimeout(t);
  }, [phase]);

  /* Tick ------------------------------------------------------------- */
  useEffect(() => {
    if (phase !== "flying") return;
    const id = setInterval(() => {
      setMult((m) => {
        const next = m + 0.01 + m * 0.001;
        // Server result wins authoritative crash point if available
        const targetCrash = lastBetResRef.current?.result?.crash_point ?? crashAtRef.current;
        if (next >= targetCrash) {
          handleCrash(targetCrash);
          return targetCrash;
        }
        const ac = parseFloat(autoCashout);
        if (activeBet != null && !settledRef.current && ac > 1 && next >= ac) {
          settleWin(ac);
        }
        return next;
      });
      setCharPos((p) => ({ x: Math.min(p.x + 0.3, 75), y: Math.max(p.y - 0.4, 15) }));
    }, 80);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, activeBet, autoCashout]);

  /* Helpers ---------------------------------------------------------- */
  function handleCrash(value: number) {
    if (settledRef.current && activeBet == null) {
      // already cashed
    }
    setPhase("crashed");
    setShake(true);
    safeTimeout(() => setShake(false), 400);
    setHistory((h) => [Number(value.toFixed(2)), ...h].slice(0, 8));

    if (activeBet != null && !settledRef.current) {
      playCrashBoom();
      setShowResult({ type: "loss", amount: activeBet, mult: value });
    }
    safeTimeout(() => {
      setActiveBet(null);
      lastBetResRef.current = null;
      setPhase("waiting");
    }, 3000);
  }

  function settleWin(atMult: number) {
    if (activeBet == null || settledRef.current) return;
    settledRef.current = true;
    const sessionId = lastBetResRef.current?.session_id;
    const optimisticPayout = activeBet * atMult;
    (atMult >= 3 ? playBigWin : playWin)();
    setShowResult({ type: "win", amount: optimisticPayout, mult: atMult });
    setPhase("cashed");

    // Persist win on the server (manual or auto cashout)
    if (sessionId) {
      supabase.functions.invoke("crash-settle-v2", {
        body: { session_id: sessionId, cashout_mult: atMult },
      }).then(({ data, error }) => {
        if (error || !data?.success) {
          toast.error(data?.error || error?.message || "Settle failed");
        } else if (data?.new_balance !== undefined) {
          useDtxStore.getState().setBalance(Number(data.new_balance));
        }
        fetchBalance();
      });
    } else {
      fetchBalance();
    }
    safeTimeout(() => {
      setPhase("flying");
    }, 1200);
  }


  async function onPlaceBet() {
    if (inFlightRef.current) return;
    if (phase !== "waiting") return toast.info("Wait for next round");
    const amt = parseFloat(bet);
    if (!amt || amt <= 0) return toast.error("Invalid bet amount");
    if (amt > balance) return toast.error("Insufficient balance");

    inFlightRef.current = true;
    try {
      playBetPlaced();
      const res = await placeBet("crash", amt, {
        auto_cashout: parseFloat(autoCashout),
        game_id: gameId,
      });
      if (!mountedRef.current) return;
      if (res?.success) {
        lastBetResRef.current = res;
        setActiveBet(amt);
        // sync local crash target to server
        if (res.result?.crash_point) crashAtRef.current = res.result.crash_point;
        toast.success(`Bet placed: ${amt} USDT`);
      } else {
        toast.error(res?.error || "Bet failed");
      }
    } catch (e: any) {
      toast.error(e.message || "Bet failed");
    } finally {
      inFlightRef.current = false;
    }
  }

  function onCashOut() {
    if (inFlightRef.current) return;
    if (phase !== "flying" || activeBet == null || settledRef.current) return;
    settleWin(mult);
  }

  /* Derived ---------------------------------------------------------- */
  const potential = (parseFloat(bet || "0") * parseFloat(autoCashout || "0")).toFixed(2);
  const multColor =
    mult < 2 ? theme.multColor : mult < 5 ? "#ffcc00" : mult < 10 ? "#ff8800" : "#ff4444";
  const showCashOut = phase === "flying" && activeBet != null && !settledRef.current;

  let mainLabel = `PLACE BET — ${bet} USDT`;
  let mainBg = "linear-gradient(135deg,#3dd9a6,#00cc44)";
  let mainColor = "#001";
  let mainDisabled = loading;
  let mainPulse = false;
  let mainOnClick: () => void = onPlaceBet;

  if (phase === "waiting" && activeBet != null) {
    mainLabel = `BET PLACED — ${activeBet} USDT ✓`;
    mainBg = "rgba(0,255,136,0.18)";
    mainColor = "#3dd9a6";
    mainDisabled = true;
  } else if (showCashOut) {
    mainLabel = `CASH OUT — ${(activeBet! * mult).toFixed(2)} USDT`;
    mainBg = "linear-gradient(135deg,#ff8800,#ff4400)";
    mainColor = "#fff";
    mainDisabled = false;
    mainPulse = true;
    mainOnClick = onCashOut;
  } else if (phase === "flying" && activeBet == null) {
    mainLabel = "WAIT FOR NEXT ROUND";
    mainBg = "rgba(255,255,255,0.06)";
    mainColor = "rgba(255,255,255,0.5)";
    mainDisabled = true;
  } else if (phase === "crashed") {
    mainLabel = "ROUND ENDED";
    mainBg = "rgba(255,255,255,0.06)";
    mainColor = "rgba(255,255,255,0.5)";
    mainDisabled = true;
  }

  /* Render ----------------------------------------------------------- */
  return (
    <div
      style={{
        minHeight: "100vh",
        background: theme.bg,
        color: "#fff",
        fontFamily: "var(--uono-font, ui-sans-serif)",
        position: "relative",
        paddingBottom: 72,
      }}
    >
      <style>{KEYFRAMES}</style>

      {/* Header */}
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 20,
          background: "rgba(0,0,0,0.4)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
          borderBottom: `1px solid ${theme.color}33`,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 12px",
        }}
      >
        <button
          onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/dtx"))}
          style={{
            height: 34,
            width: 34,
            borderRadius: "50%",
            background: "rgba(255,255,255,0.04)",
            border: `1px solid ${theme.color}66`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: theme.color,
          }}
          aria-label="Back"
        >
          <ArrowLeft size={16} />
        </button>
        <span style={{ fontSize: 22, filter: `drop-shadow(0 0 6px ${theme.color})` }}>{theme.icon}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 8, letterSpacing: 3, color: "rgba(255,255,255,0.4)" }}>LIVE GAME</div>
          <div style={{ fontSize: 14, fontWeight: 800, color: theme.color, letterSpacing: 1 }}>
            {theme.name}
          </div>
        </div>
        <button
          onClick={() => navigate("/dtx/deposit")}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            background: `${theme.color}18`,
            border: `1px solid ${theme.color}55`,
            borderRadius: 20,
            padding: "6px 10px",
            color: theme.color,
            fontFamily: "monospace",
            fontSize: 12,
            fontWeight: 800,
          }}
        >
          <span>🪙</span>
          <span>{balance.toFixed(2)} USDT</span>
          <span
            style={{
              background: theme.color,
              color: "#001",
              borderRadius: "50%",
              width: 18,
              height: 18,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 12,
            }}
          >
            +
          </span>
        </button>
      </div>

      {/* History */}
      <div
        style={{
          display: "flex",
          gap: 6,
          padding: "8px 14px",
          background: "rgba(0,0,0,0.3)",
          overflowX: "auto",
          scrollbarWidth: "none",
        }}
        className="no-scrollbar"
      >
        {history.map((h, i) => {
          const big = h >= 2;
          return (
            <span
              key={i}
              style={{
                background: big ? theme.color : "#ff3355",
                color: big ? "#001" : "#fff",
                borderRadius: 20,
                padding: "4px 10px",
                fontSize: 11,
                fontWeight: 800,
                fontFamily: "monospace",
                whiteSpace: "nowrap",
              }}
            >
              {h.toFixed(2)}x
            </span>
          );
        })}
      </div>

      {/* Game screen */}
      <div
        style={{
          position: "relative",
          margin: "0 12px",
          background: "rgba(0,0,0,0.2)",
          border: `1px solid ${theme.color}22`,
          borderRadius: 16,
          overflow: "hidden",
          height: 280,
          animation: shake ? "cbShake 0.4s" : undefined,
        }}
      >
        <BgLayer theme={theme} />

        {/* SVG flight path */}
        <svg
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={`g-${gameId}`} x1="0" x2="1" y1="1" y2="0">
              <stop offset="0%" stopColor={`${theme.color}00`} />
              <stop offset="100%" stopColor={theme.color} />
            </linearGradient>
          </defs>
          <path
            d={`M 8 78 Q ${(8 + charPos.x) / 2} 78 ${charPos.x} ${charPos.y}`}
            fill="none"
            stroke={`url(#g-${gameId})`}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {/* Character */}
        <div
          style={{
            position: "absolute",
            left: `${charPos.x}%`,
            top: `${charPos.y}%`,
            fontSize: 48,
            filter: `drop-shadow(0 0 16px ${theme.color})`,
            transition: "left 0.08s linear, top 0.08s linear",
            animation: theme.charAnim,
            transformOrigin: "center",
          }}
        >
          {theme.icon}
        </div>

        {/* Multiplier */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              fontSize: 48,
              fontWeight: 800,
              fontFamily: "monospace",
              color: multColor,
              textShadow: `0 0 24px ${multColor}, 0 0 48px ${multColor}`,
              animation: mult > 10 ? "cbPulseBtn 0.6s infinite" : undefined,
            }}
          >
            {mult.toFixed(2)}x
          </div>
        </div>

        {/* Crashed overlay */}
        {phase === "crashed" && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "rgba(0,0,0,0.6)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              animation: "cbPopIn 0.3s ease-out",
            }}
          >
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: theme.color,
                animation: "cbFlash 0.4s ease-out forwards",
              }}
            />
            <div style={{ position: "relative", textAlign: "center" }}>
              <div style={{ fontSize: 12, letterSpacing: 4, color: "#ff4444" }}>CRASHED @</div>
              <div style={{ fontSize: 40, color: "#ff4444", fontFamily: "monospace", fontWeight: 800 }}>
                {mult.toFixed(2)}x
              </div>
            </div>
          </div>
        )}

        {/* Win/Loss overlay */}
        {showResult && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "rgba(0,0,0,0.7)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              animation: "cbPopIn 0.3s ease-out",
              zIndex: 5,
            }}
          >
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 48 }}>{showResult.type === "win" ? "🎉" : "💥"}</div>
              <div
                style={{
                  fontSize: 28,
                  fontWeight: 800,
                  fontFamily: "monospace",
                  color: showResult.type === "win" ? "#3dd9a6" : "#ff4444",
                }}
              >
                {showResult.type === "win" ? "+" : "-"}${showResult.amount.toFixed(2)}
              </div>
              <div style={{ fontSize: 11, letterSpacing: 2, color: "rgba(255,255,255,0.6)" }}>
                @ {showResult.mult.toFixed(2)}x
              </div>
            </div>
          </div>
        )}

        {/* Waiting label */}
        {phase === "waiting" && (
          <div
            style={{
              position: "absolute",
              bottom: 10,
              left: 0,
              right: 0,
              textAlign: "center",
              fontSize: 11,
              letterSpacing: 3,
              color: theme.color,
            }}
          >
            PLACE YOUR BET
          </div>
        )}
      </div>

      {/* Bet controls */}
      <div
        style={{
          margin: "12px",
          padding: 12,
          borderRadius: 16,
          background: "rgba(0,0,0,0.4)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
          border: `1px solid ${theme.color}22`,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        {/* Auto cashout */}
        <div style={pillRow}>
          <span style={{ fontSize: 11, color: "rgba(255,255,255,0.5)" }}>Auto Cashout:</span>
          <input
            type="number"
            value={autoCashout}
            min={1.01}
            step={0.1}
            onChange={(e) => setAutoCashout(e.target.value)}
            disabled={activeBet != null}
            style={{
              background: "transparent",
              border: 0,
              outline: 0,
              color: "#fff",
              fontFamily: "monospace",
              fontWeight: 700,
              fontSize: 13,
              textAlign: "right",
              flex: 1,
            }}
          />
          <span style={{ fontSize: 11, color: "rgba(255,255,255,0.5)" }}>x</span>
        </div>

        {/* Potential */}
        <div style={{ ...pillRow, justifyContent: "center" }}>
          <span style={{ fontSize: 11, color: "rgba(255,255,255,0.5)" }}>Potential Win:</span>
          <span
            style={{
              color: theme.color,
              fontWeight: 800,
              fontFamily: "monospace",
              fontSize: 13,
              textShadow: `0 0 6px ${theme.color}`,
            }}
          >
            ${potential} USDT
          </span>
        </div>

        {/* Chips */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 6 }}>
          {CHIPS.map((c) => {
            const active = parseFloat(bet) === c;
            return (
              <button
                key={c}
                onClick={() => setBet(c.toFixed(2))}
                disabled={activeBet != null}
                style={{
                  padding: "8px 0",
                  borderRadius: 8,
                  fontSize: 12,
                  fontWeight: 800,
                  fontFamily: "monospace",
                  border: active ? "1px solid transparent" : "1px solid rgba(255,255,255,0.08)",
                  background: active ? theme.color : "rgba(255,255,255,0.04)",
                  color: active ? "#001" : "rgba(255,255,255,0.7)",
                  boxShadow: active ? `0 0 12px ${theme.color}66` : undefined,
                  cursor: activeBet != null ? "not-allowed" : "pointer",
                }}
              >
                ${c}
              </button>
            );
          })}
        </div>

        {/* Bet input + ½ / 2x */}
        <div style={{ display: "flex", gap: 6 }}>
          <input
            type="number"
            value={bet}
            onChange={(e) => setBet(e.target.value)}
            disabled={activeBet != null}
            min={0.1}
            step={0.1}
            style={{
              flex: 1,
              padding: "10px 12px",
              borderRadius: 8,
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.08)",
              color: "#fff",
              fontFamily: "monospace",
              fontWeight: 700,
              fontSize: 14,
              outline: 0,
            }}
          />
          <button
            onClick={() => setBet(Math.max(0.1, parseFloat(bet) / 2).toFixed(2))}
            disabled={activeBet != null}
            style={smallBtn}
          >
            ½
          </button>
          <button
            onClick={() => setBet((parseFloat(bet) * 2).toFixed(2))}
            disabled={activeBet != null}
            style={smallBtn}
          >
            2x
          </button>
        </div>

        {/* Main button */}
        <button
          onClick={mainOnClick}
          disabled={mainDisabled}
          style={{
            padding: "14px 0",
            borderRadius: 12,
            border: 0,
            background: mainBg,
            color: mainColor,
            fontSize: 14,
            fontWeight: 800,
            letterSpacing: 1.2,
            cursor: mainDisabled ? "not-allowed" : "pointer",
            opacity: mainDisabled ? 0.85 : 1,
            animation: mainPulse ? "cbPulseBtn 1s infinite" : undefined,
            transition: "transform 0.1s",
          }}
        >
          {loading ? "…" : mainLabel}
        </button>

        {/* Auto bet accordion */}
        <button
          onClick={() => setAutoOpen((v) => !v)}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.06)",
            color: "#fff",
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Bot size={14} style={{ color: theme.color }} /> Auto Bet
          </span>
          <ChevronDown size={14} style={{ transform: autoOpen ? "rotate(180deg)" : undefined, transition: "0.15s" }} />
        </button>
        {autoOpen && (
          <div style={{ fontSize: 11, color: "rgba(255,255,255,0.5)", padding: "0 4px" }}>
            Auto-bet repeats your last bet each round until you stop. Coming soon.
          </div>
        )}
      </div>

      {/* Bottom nav (shared with the rest of /dtx) */}
      <UonoBottomNav />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Style helpers                                                        */
/* ------------------------------------------------------------------ */
const pillRow: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "10px 12px",
  borderRadius: 10,
  background: "rgba(255,255,255,0.04)",
  border: "1px solid rgba(255,255,255,0.06)",
};
const smallBtn: CSSProperties = {
  padding: "0 14px",
  borderRadius: 8,
  background: "rgba(255,255,255,0.04)",
  border: "1px solid rgba(255,255,255,0.08)",
  color: "rgba(255,255,255,0.7)",
  fontWeight: 800,
  fontSize: 12,
  cursor: "pointer",
};
