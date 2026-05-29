import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Users, Dices, DollarSign, TrendingUp, Activity } from "lucide-react";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from "recharts";

const ALL_GAMES = ["crash", "mines", "plinko", "dice", "coinflip", "limbo", "wheel", "keno", "hilo"];
const GAME_COLORS: Record<string, string> = {
  crash: "#10B981", mines: "#F59E0B", plinko: "#3B82F6", dice: "#8B5CF6", coinflip: "#EC4899",
  limbo: "#F97316", wheel: "#06B6D4", keno: "#84CC16", hilo: "#E11D48",
};

const tooltipStyle = { background: "#0f0f1a", border: "1px solid hsl(45,100%,60%,0.2)", borderRadius: 8, color: "#fff" };

export default function AdminOverview() {
  const [stats, setStats] = useState({ totalUsers: 0, betsToday: 0, volumeToday: 0, profitToday: 0 });
  const [gameBreakdown, setGameBreakdown] = useState<any[]>([]);
  const [dailyVolume, setDailyVolume] = useState<any[]>([]);
  const [recentRounds, setRecentRounds] = useState<any[]>([]);

  const load = useCallback(async () => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

    const [walletsRes, betsRes, profilesRes] = await Promise.all([
      supabase.from("casino_wallets").select("user_id"),
      supabase.from("casino_bets").select("*"),
      supabase.from("profiles").select("id"),
    ]);

    const bets = betsRes.data || [];
    const todayBets = bets.filter(b => (b.created_at || "") >= todayStart);

    setStats({
      totalUsers: (profilesRes.data || []).length,
      betsToday: todayBets.length,
      volumeToday: todayBets.reduce((s, b) => s + Number(b.bet_amount || 0), 0),
      profitToday: todayBets.reduce((s, b) => s + Number(b.bet_amount || 0) - Number(b.payout || 0), 0),
    });

    // Game breakdown (7 days)
    const weekStart = new Date(now.getTime() - 7 * 86400000).toISOString();
    const weekBets = bets.filter(b => (b.created_at || "") >= weekStart);
    setGameBreakdown(ALL_GAMES.map(g => {
      const gb = weekBets.filter(b => b.game_type === g);
      return { game: g, bets: gb.length, volume: gb.reduce((s, b) => s + Number(b.bet_amount || 0), 0) };
    }));

    // Daily volume (30 days)
    const dailyMap: Record<string, number> = {};
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      dailyMap[d.toISOString().slice(0, 10)] = 0;
    }
    bets.forEach(b => {
      const day = (b.created_at || "").slice(0, 10);
      if (dailyMap[day] !== undefined) dailyMap[day] += Number(b.bet_amount || 0);
    });
    setDailyVolume(Object.entries(dailyMap).map(([date, vol]) => ({ date: date.slice(5), volume: +vol.toFixed(2) })));

    // Recent rounds
    const { data: sessions } = await supabase
      .from("game_sessions").select("*")
      .order("created_at", { ascending: false }).limit(10);
    
    if (sessions && sessions.length > 0) {
      const userIds = [...new Set(sessions.map(s => s.user_id))];
      const { data: profiles } = await supabase.from("profiles").select("id, email").in("id", userIds);
      const profileMap: Record<string, string> = {};
      (profiles || []).forEach(p => { profileMap[p.id] = p.email || "Unknown"; });
      setRecentRounds(sessions.map(s => ({ ...s, email: profileMap[s.user_id] || s.user_id.slice(0, 8) })));
    }
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(load, 10000);
    // Realtime: refresh immediately on any new bet, wallet change, or game session
    const ch = supabase
      .channel("admin-overview-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "casino_bets" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "casino_wallets" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "game_sessions" }, () => load())
      .subscribe();
    return () => { clearInterval(interval); supabase.removeChannel(ch); };
  }, [load]);

  const statCards = [
    { label: "Total Users", value: stats.totalUsers.toLocaleString(), icon: Users, color: "casino-gold-text" },
    { label: "Bets Today", value: stats.betsToday.toLocaleString(), icon: Dices, color: "casino-neon-text" },
    { label: "Volume Today", value: `$${stats.volumeToday.toFixed(2)}`, icon: TrendingUp, color: "casino-gold-text" },
    { label: "House Profit Today", value: `$${stats.profitToday.toFixed(2)}`, icon: DollarSign, color: stats.profitToday >= 0 ? "casino-neon-text" : "text-red-400" },
  ];

  return (
    <div className="space-y-6">
      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {statCards.map((s, i) => (
          <div key={i} className="rounded-xl p-4 border" style={{ background: "#0f0f1a", borderColor: "hsl(45,100%,60%,0.15)" }}>
            <div className="flex items-center gap-2 mb-2">
              <s.icon className={`h-4 w-4 ${s.color}`} />
              <span className="text-[10px] uppercase tracking-widest text-white/30">{s.label}</span>
            </div>
            <div className={`text-xl font-bold ${s.color}`}>{s.value}</div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Bets by game */}
        <div className="rounded-xl p-4 border" style={{ background: "#0f0f1a", borderColor: "hsl(45,100%,60%,0.1)" }}>
          <h3 className="text-xs font-bold text-white/60 uppercase tracking-widest mb-4">Bets by Game (7d)</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={gameBreakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis dataKey="game" stroke="rgba(255,255,255,0.2)" fontSize={10} />
                <YAxis stroke="rgba(255,255,255,0.2)" fontSize={10} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="bets" radius={[4, 4, 0, 0]}>
                  {gameBreakdown.map((e, i) => (
                    <Cell key={i} fill={GAME_COLORS[e.game] || "#10B981"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Daily volume */}
        <div className="rounded-xl p-4 border" style={{ background: "#0f0f1a", borderColor: "hsl(45,100%,60%,0.1)" }}>
          <h3 className="text-xs font-bold text-white/60 uppercase tracking-widest mb-4">Daily Volume (30d)</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dailyVolume}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis dataKey="date" stroke="rgba(255,255,255,0.2)" fontSize={10} />
                <YAxis stroke="rgba(255,255,255,0.2)" fontSize={10} />
                <Tooltip contentStyle={tooltipStyle} />
                <Line type="monotone" dataKey="volume" stroke="hsl(45,100%,60%)" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Live feed */}
      <div className="rounded-xl border overflow-hidden" style={{ background: "#0f0f1a", borderColor: "hsl(45,100%,60%,0.1)" }}>
        <div className="px-4 py-3 border-b border-white/[0.06] flex items-center gap-2">
          <Activity className="h-3.5 w-3.5 casino-neon-text animate-pulse" />
          <h3 className="text-xs font-bold text-white/60 uppercase tracking-widest">Live Feed — Last 10 Rounds</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-white/25 border-b border-white/[0.04]">
                <th className="text-left p-3">User</th>
                <th className="text-left p-3">Game</th>
                <th className="text-right p-3">Bet</th>
                <th className="text-right p-3">Multi</th>
                <th className="text-right p-3">Payout</th>
                <th className="text-center p-3">Status</th>
                <th className="text-right p-3">Time</th>
              </tr>
            </thead>
            <tbody>
              {recentRounds.map((r: any, i: number) => (
                <tr key={r.id} className={`border-b border-white/[0.03] ${i % 2 === 0 ? "" : "bg-white/[0.01]"}`}>
                  <td className="p-3 text-white/60">{r.email}</td>
                  <td className="p-3 text-white capitalize">{r.game_type}</td>
                  <td className="p-3 text-right text-white">{Number(r.bet_amount).toFixed(2)}</td>
                  <td className="p-3 text-right casino-gold-text">{r.multiplier ? `${Number(r.multiplier).toFixed(2)}x` : "—"}</td>
                  <td className="p-3 text-right text-white">{Number(r.payout || 0).toFixed(2)}</td>
                  <td className="p-3 text-center">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      r.status === "completed" && Number(r.payout || 0) > Number(r.bet_amount)
                        ? "bg-emerald-500/10 text-emerald-400"
                        : "bg-red-500/10 text-red-400"
                    }`}>
                      {r.status === "completed" && Number(r.payout || 0) > Number(r.bet_amount) ? "WIN" : "LOSS"}
                    </span>
                  </td>
                  <td className="p-3 text-right text-white/30">{r.created_at ? new Date(r.created_at).toLocaleTimeString() : "—"}</td>
                </tr>
              ))}
              {recentRounds.length === 0 && (
                <tr><td colSpan={7} className="p-8 text-center text-white/20">No rounds yet</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
