import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Target, Flame, Calendar, Trophy, Loader2, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import UonoBottomNav from "@/components/casino/UonoBottomNav";

const MINT = "#3dd9a6";
const ORANGE = "#ff8d2a";
const GOLD = "#ffcc00";

interface TaskDef {
  id: string;
  title: string;
  description: string;
  target: number;
  reward: number;
  scope: "daily" | "weekly";
  metric: "bets" | "wagered" | "wins" | "games_unique";
}

const TASKS: TaskDef[] = [
  // Daily
  { id: "d1", title: "First bet of the day", description: "Place any bet to warm up", scope: "daily", metric: "bets", target: 1, reward: 0.10 },
  { id: "d2", title: "Wager $10", description: "Spread it across any games", scope: "daily", metric: "wagered", target: 10, reward: 0.50 },
  { id: "d3", title: "Play 3 different games", description: "Variety bonus", scope: "daily", metric: "games_unique", target: 3, reward: 1.00 },
  { id: "d4", title: "Win 5 rounds", description: "Stack the wins", scope: "daily", metric: "wins", target: 5, reward: 1.50 },
  // Weekly
  { id: "w1", title: "Place 50 bets", description: "Consistency pays", scope: "weekly", metric: "bets", target: 50, reward: 5 },
  { id: "w2", title: "Wager $250", description: "Big week energy", scope: "weekly", metric: "wagered", target: 250, reward: 10 },
  { id: "w3", title: "Win 25 rounds", description: "Sharp shooter", scope: "weekly", metric: "wins", target: 25, reward: 7.5 },
  { id: "w4", title: "Try 5 unique games", description: "Explorer", scope: "weekly", metric: "games_unique", target: 5, reward: 3 },
];

type Progress = Record<TaskDef["metric"], number>;

function startOfDayUTC(): string {
  const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d.toISOString();
}
function startOfWeekUTC(): string {
  const d = new Date(); d.setUTCHours(0, 0, 0, 0);
  const day = (d.getUTCDay() + 6) % 7; // Monday=0
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString();
}

export default function DtxTasksPage() {
  const [loading, setLoading] = useState(true);
  const [daily, setDaily] = useState<Progress>({ bets: 0, wagered: 0, wins: 0, games_unique: 0 });
  const [weekly, setWeekly] = useState<Progress>({ bets: 0, wagered: 0, wins: 0, games_unique: 0 });
  const [claimed, setClaimed] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem("dtx_tasks_claimed_v1") || "[]")); }
    catch { return new Set(); }
  });

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) { setLoading(false); return; }
      const [d, w] = await Promise.all([
        supabase.from("casino_bets").select("bet_amount, is_win, game_type").eq("user_id", auth.user.id).gte("created_at", startOfDayUTC()),
        supabase.from("casino_bets").select("bet_amount, is_win, game_type").eq("user_id", auth.user.id).gte("created_at", startOfWeekUTC()),
      ]);
      const calc = (rows: any[] | null): Progress => {
        const r = rows ?? [];
        return {
          bets: r.length,
          wagered: r.reduce((s, b) => s + Number(b.bet_amount || 0), 0),
          wins: r.filter((b) => b.is_win).length,
          games_unique: new Set(r.map((b) => b.game_type)).size,
        };
      };
      setDaily(calc(d.data));
      setWeekly(calc(w.data));
      setLoading(false);
    })();
  }, []);

  const persistClaimed = (next: Set<string>) => {
    setClaimed(next);
    localStorage.setItem("dtx_tasks_claimed_v1", JSON.stringify([...next]));
  };

  const claim = (t: TaskDef) => {
    persistClaimed(new Set(claimed).add(`${t.id}-${t.scope === "daily" ? startOfDayUTC() : startOfWeekUTC()}`));
    toast.success(`+$${t.reward.toFixed(2)} queued`, {
      description: "Your reward will be added on the next admin sync.",
    });
  };

  const renderTask = (t: TaskDef) => {
    const prog = (t.scope === "daily" ? daily : weekly)[t.metric];
    const pct = Math.min(100, Math.round((prog / t.target) * 100));
    const done = prog >= t.target;
    const key = `${t.id}-${t.scope === "daily" ? startOfDayUTC() : startOfWeekUTC()}`;
    const alreadyClaimed = claimed.has(key);
    const fmtVal = t.metric === "wagered" ? `$${prog.toFixed(2)}` : prog.toString();
    const fmtTarget = t.metric === "wagered" ? `$${t.target}` : t.target.toString();
    return (
      <li
        key={t.id}
        className="rounded-2xl p-3.5 flex flex-col gap-2.5"
        style={{
          background: "var(--uono-surface, #111)",
          border: `1px solid ${done ? MINT + "55" : "var(--uono-border, #1f1f1f)"}`,
          boxShadow: done ? `0 0 18px ${MINT}22` : "none",
        }}
      >
        <div className="flex items-start gap-3">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
            style={{
              background: done ? `${MINT}22` : `${ORANGE}18`,
              color: done ? MINT : ORANGE,
            }}
          >
            {done ? <CheckCircle2 className="h-4 w-4" /> : <Target className="h-4 w-4" />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[14px] font-bold text-white">{t.title}</div>
            <div className="text-[11px] mt-0.5" style={{ color: "var(--uono-text-dim, #9aa0a6)" }}>{t.description}</div>
          </div>
          <div
            className="rounded-md px-2 py-1 font-mono text-[12px] font-extrabold whitespace-nowrap"
            style={{ background: `${GOLD}18`, color: GOLD, border: `1px solid ${GOLD}33` }}
          >
            +${t.reward.toFixed(2)}
          </div>
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-1" style={{ color: "var(--uono-text-dim, #9aa0a6)" }}>
            <span>{fmtVal} / {fmtTarget}</span>
            <span className="font-mono">{pct}%</span>
          </div>
          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
            <div
              className="h-full transition-all"
              style={{
                width: `${pct}%`,
                background: `linear-gradient(90deg, ${MINT}, ${done ? MINT : ORANGE})`,
              }}
            />
          </div>
        </div>

        <button
          onClick={() => claim(t)}
          disabled={!done || alreadyClaimed}
          className="rounded-lg py-2 text-[12px] font-extrabold tracking-wide transition-all disabled:opacity-50"
          style={{
            background: alreadyClaimed ? "rgba(255,255,255,0.05)" : done ? MINT : "rgba(255,255,255,0.04)",
            color: alreadyClaimed ? "#9aa0a6" : done ? "#062b1f" : "#9aa0a6",
            border: done && !alreadyClaimed ? `1px solid ${MINT}` : "1px solid rgba(255,255,255,0.06)",
            boxShadow: done && !alreadyClaimed ? `0 0 14px ${MINT}55` : "none",
          }}
        >
          {alreadyClaimed ? (
            <span className="inline-flex items-center gap-1.5 justify-center"><Lock className="h-3 w-3" /> CLAIMED</span>
          ) : done ? "CLAIM REWARD" : "IN PROGRESS"}
        </button>
      </li>
    );
  };

  return (
    <div className="min-h-screen pb-24 text-white" style={{ background: "var(--uono-bg, #0a0a0a)" }}>
      {/* Header */}
      <header
        className="sticky top-0 z-30 backdrop-blur-md"
        style={{
          background: "color-mix(in srgb, var(--uono-bg, #0a0a0a) 88%, transparent)",
          borderBottom: "1px solid var(--uono-border, #1f1f1f)",
        }}
      >
        <div className="flex items-center gap-3 px-4 py-3 max-w-3xl mx-auto">
          <Link
            to="/dtx"
            className="flex h-9 w-9 items-center justify-center rounded-full"
            style={{ background: "var(--uono-surface, #111)", border: "1px solid var(--uono-border, #1f1f1f)" }}
          >
            <ArrowLeft className="h-4 w-4" style={{ color: MINT }} />
          </Link>
          <div className="flex-1 min-w-0">
            <div className="text-[9px] tracking-[3px]" style={{ color: "var(--uono-text-dim, #9aa0a6)" }}>EARN MORE</div>
            <h1 className="font-bold text-base flex items-center gap-2">
              <Trophy className="h-4 w-4" style={{ color: GOLD }} /> Daily & Weekly Tasks
            </h1>
          </div>
        </div>
      </header>

      {/* Hero band */}
      <section className="px-4 pt-4 max-w-3xl mx-auto">
        <div
          className="relative overflow-hidden rounded-2xl p-4"
          style={{
            background: `linear-gradient(135deg, ${MINT}1c, ${ORANGE}14 60%, transparent)`,
            border: `1px solid ${MINT}33`,
          }}
        >
          <div className="absolute -top-10 -right-10 h-32 w-32 rounded-full" style={{ background: `radial-gradient(circle, ${MINT}55, transparent 70%)` }} />
          <div className="relative flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl" style={{ background: `${GOLD}1f`, color: GOLD, border: `1px solid ${GOLD}44` }}>
              <Flame className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[16px] font-extrabold">Complete tasks. Stack rewards.</div>
              <div className="text-[12px]" style={{ color: "var(--uono-text-dim, #9aa0a6)" }}>
                Daily resets at 00:00 UTC · Weekly resets every Monday
              </div>
            </div>
          </div>
        </div>
      </section>

      <main className="px-4 pt-5 pb-4 max-w-3xl mx-auto space-y-6">
        {loading ? (
          <div className="py-16 flex justify-center"><Loader2 className="h-5 w-5 animate-spin" style={{ color: MINT }} /></div>
        ) : (
          <>
            <section>
              <div className="flex items-center gap-2 mb-3 px-1">
                <Calendar className="h-4 w-4" style={{ color: ORANGE }} />
                <h2 className="font-bold text-[13px] tracking-[2px] uppercase" style={{ color: ORANGE }}>Daily Tasks</h2>
                <span className="text-[10px] ml-auto" style={{ color: "var(--uono-text-dim, #9aa0a6)" }}>
                  Resets in {hoursUntilMidnightUTC()}h
                </span>
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">{TASKS.filter((t) => t.scope === "daily").map(renderTask)}</ul>
            </section>

            <section>
              <div className="flex items-center gap-2 mb-3 px-1">
                <Trophy className="h-4 w-4" style={{ color: MINT }} />
                <h2 className="font-bold text-[13px] tracking-[2px] uppercase" style={{ color: MINT }}>Weekly Quests</h2>
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">{TASKS.filter((t) => t.scope === "weekly").map(renderTask)}</ul>
            </section>

            <p className="text-[10px] text-center pt-2" style={{ color: "var(--uono-text-dim, #9aa0a6)" }}>
              Tasks track from your real bet history. Rewards are credited on the next admin sync.
            </p>
          </>
        )}
      </main>

      <UonoBottomNav />
    </div>
  );
}

function hoursUntilMidnightUTC(): number {
  const now = new Date();
  const next = new Date(now); next.setUTCHours(24, 0, 0, 0);
  return Math.max(0, Math.round((next.getTime() - now.getTime()) / 3_600_000));
}
