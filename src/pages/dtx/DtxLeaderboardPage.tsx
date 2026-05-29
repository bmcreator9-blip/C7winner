import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Trophy, Medal, Loader2, RefreshCw, Crown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface Row {
  rank: number;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  total_wagered: number;
  total_profit: number;
  bet_count: number;
}
interface MyRank { rank: number; total_wagered: number; total_profit: number; bet_count: number; }

type Scope = "weekly" | "monthly";

export default function DtxLeaderboardPage() {
  const [scope, setScope] = useState<Scope>("weekly");
  const [rows, setRows] = useState<Row[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [myRank, setMyRank] = useState<MyRank | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchData = async (s: Scope = scope) => {
    setLoading(true);
    const rpc = s === "monthly" ? "get_monthly_leaderboard" : "get_weekly_leaderboard";
    const [{ data: auth }, { data }, { data: mine }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.rpc(rpc as any),
      supabase.rpc("get_my_leaderboard_rank", { _scope: s } as any),
    ]);
    setMe(auth.user?.id ?? null);
    setRows(((data as any[]) ?? []).map((r) => ({
      rank: Number(r.rank), user_id: r.user_id, display_name: r.display_name,
      avatar_url: r.avatar_url, total_wagered: Number(r.total_wagered),
      total_profit: Number(r.total_profit), bet_count: Number(r.bet_count),
    })));
    const m = (mine as any[] | null)?.[0];
    setMyRank(m ? { rank: Number(m.rank), total_wagered: Number(m.total_wagered), total_profit: Number(m.total_profit), bet_count: Number(m.bet_count) } : null);
    setLoading(false);
  };

  useEffect(() => { fetchData(scope); /* eslint-disable-next-line */ }, [scope]);

  const podium = rows.slice(0, 3);
  const rest = rows.slice(3);

  return (
    <div className="min-h-screen text-white pb-24" style={{ background: "var(--uono-bg, #04100B)" }}>
      <header className="sticky top-0 z-20 backdrop-blur border-b" style={{ background: "color-mix(in srgb, var(--uono-bg, #04100B) 88%, transparent)", borderColor: "rgba(255,255,255,0.08)" }}>
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
          <Link to="/dtx" className="p-2 -ml-2 hover:bg-white/5 rounded-md"><ArrowLeft className="h-4 w-4" style={{ color: "#3dd9a6" }} /></Link>
          <div className="flex-1">
            <h1 className="font-bold text-lg leading-none flex items-center gap-2">
              <Trophy className="h-4 w-4" style={{ color: "#ffcc00" }} /> Leaderboard
            </h1>
            <p className="text-[11px] text-white/50 mt-0.5">Top 20 wagering players</p>
          </div>
          <button onClick={() => fetchData()} disabled={loading} className="p-2 rounded-md hover:bg-white/5 disabled:opacity-50">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4 text-white/60" />}
          </button>
        </div>
        {/* Tabs */}
        <div className="max-w-3xl mx-auto px-4 pb-3 flex gap-2">
          {(["weekly", "monthly"] as Scope[]).map((s) => {
            const active = scope === s;
            return (
              <button key={s} onClick={() => setScope(s)}
                className="flex-1 py-2 rounded-lg text-[12px] font-extrabold tracking-wide uppercase transition-all"
                style={{
                  background: active ? "linear-gradient(135deg,#3dd9a6,#ffcc00)" : "rgba(255,255,255,0.04)",
                  color: active ? "#04100B" : "rgba(255,255,255,0.6)",
                  boxShadow: active ? "0 0 18px rgba(255,107,53,0.45)" : "none",
                  border: "1px solid rgba(255,255,255,0.06)",
                }}>
                {s}
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-4 space-y-4">
        {loading ? (
          <div className="py-16 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-white/50" /></div>
        ) : rows.length === 0 ? (
          <div className="py-16 text-center text-white/50 text-sm">No qualifying bets {scope === "monthly" ? "this month" : "this week"} yet.</div>
        ) : (
          <>
            {podium.length > 0 && (
              <section className="grid grid-cols-3 gap-2 items-end">
                {[1, 0, 2].map((order) => {
                  const r = podium[order];
                  if (!r) return <div key={order} />;
                  const heights = ["h-28", "h-36", "h-24"][order];
                  const grads = [
                    "linear-gradient(180deg, rgba(203,213,225,0.25), rgba(15,23,42,0.1))",
                    "linear-gradient(180deg, rgba(255,204,0,0.35), rgba(255,107,53,0.1))",
                    "linear-gradient(180deg, rgba(180,83,9,0.3), rgba(120,53,15,0.1))",
                  ][order];
                  const colors = ["#cbd5e1", "#ffcc00", "#fbbf24"][order];
                  const icons = [<Medal key="s" className="h-4 w-4" />, <Crown key="g" className="h-5 w-5" />, <Medal key="b" className="h-4 w-4" />][order];
                  return (
                    <div key={r.user_id} className={`rounded-xl p-3 flex flex-col justify-end ${heights}`}
                      style={{ background: grads, border: `1px solid ${colors}55`, boxShadow: order === 0 ? `0 0 22px ${colors}33` : "none" }}>
                      <div className="flex items-center justify-center gap-1" style={{ color: colors }}>{icons}<span className="font-mono text-xs">#{r.rank}</span></div>
                      <div className="text-center text-[12px] font-bold text-white truncate mt-1">{r.display_name}</div>
                      <div className="text-center font-mono text-[11px] text-white/80 mt-0.5">${r.total_wagered.toFixed(0)}</div>
                    </div>
                  );
                })}
              </section>
            )}

            <section className="rounded-xl overflow-hidden" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}>
              <ul className="divide-y" style={{ borderColor: "rgba(255,255,255,0.04)" }}>
                {rest.map((r) => {
                  const isMe = r.user_id === me;
                  return (
                    <li key={r.user_id} className="px-4 py-3 flex items-center gap-3" style={isMe ? { background: "rgba(255,204,0,0.08)" } : undefined}>
                      <div className="w-7 text-center font-mono text-sm text-white/50">#{r.rank}</div>
                      <div className="w-8 h-8 rounded-full bg-white/5 ring-1 ring-white/10 overflow-hidden flex-shrink-0">
                        {r.avatar_url ? <img src={r.avatar_url} alt="" className="w-full h-full object-cover" />
                          : <div className="w-full h-full flex items-center justify-center text-[11px] text-white/40 font-bold">{r.display_name.charAt(0).toUpperCase()}</div>}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold truncate">{r.display_name} {isMe && <span className="text-[10px] ml-1" style={{ color: "#ffcc00" }}>YOU</span>}</div>
                        <div className="text-[11px] text-white/50">{r.bet_count} bets</div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono tabular-nums text-sm text-white">${r.total_wagered.toFixed(0)}</div>
                        <div className={`font-mono text-[11px] ${r.total_profit >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                          {r.total_profit >= 0 ? "+" : ""}{r.total_profit.toFixed(0)}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          </>
        )}

        {/* My Rank Card */}
        {me && (
          <section className="rounded-2xl p-4 sticky bottom-20 z-10"
            style={{ background: "linear-gradient(135deg, rgba(255,107,53,0.18), rgba(255,204,0,0.12))", border: "1px solid rgba(255,107,53,0.4)", backdropFilter: "blur(8px)" }}>
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl"
                style={{ background: "rgba(0,0,0,0.35)", border: "1px solid rgba(255,204,0,0.4)" }}>
                <Trophy className="h-5 w-5" style={{ color: "#ffcc00" }} />
              </div>
              <div className="flex-1">
                <div className="text-[10px] tracking-widest uppercase text-white/60">Your rank · {scope}</div>
                {myRank ? (
                  <div className="flex items-baseline gap-2 mt-0.5">
                    <span className="font-mono text-2xl font-extrabold" style={{ color: "#ffcc00" }}>#{myRank.rank}</span>
                    <span className="text-[11px] text-white/70">· ${myRank.total_wagered.toFixed(2)} wagered · {myRank.bet_count} bets</span>
                  </div>
                ) : (
                  <div className="text-[12px] text-white/70 mt-0.5">Place your first bet to enter the rankings.</div>
                )}
              </div>
            </div>
          </section>
        )}

        <p className="text-[10px] text-white/40 text-center px-4">
          {scope === "monthly" ? "Resets on the 1st of each month at 00:00 UTC." : "Resets every Monday at 00:00 UTC."}
        </p>
      </main>
    </div>
  );
}
