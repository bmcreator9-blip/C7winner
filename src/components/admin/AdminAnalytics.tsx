import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Cell, PieChart, Pie,
} from "recharts";
import { TrendingUp, Users, Gamepad2, Clock, Loader2 } from "lucide-react";

const GAME_COLORS: Record<string, string> = {
  crash: "#10B981", mines: "#F59E0B", plinko: "#3B82F6", dice: "#8B5CF6",
  coinflip: "#EC4899", limbo: "#F97316", wheel: "#06B6D4", keno: "#84CC16", hilo: "#E11D48",
};

const cardStyle = { background: "#0f0f1a", borderColor: "hsl(45,100%,60%,0.1)" };
const tooltipStyle = { background: "#0f0f1a", border: "1px solid hsl(45,100%,60%,0.2)", borderRadius: 8, color: "#fff" };

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function AdminAnalytics() {
  const [loading, setLoading] = useState(true);
  const [retention, setRetention] = useState<any[]>([]);
  const [gamePopularity, setGamePopularity] = useState<any[]>([]);
  const [depositFunnel, setDepositFunnel] = useState<any[]>([]);
  const [heatmap, setHeatmap] = useState<number[][]>([]);

  const load = useCallback(async () => {
    setLoading(true);

    const [betsRes, profilesRes, walletsRes, depositsRes] = await Promise.all([
      supabase.from("casino_bets").select("user_id, game_type, created_at"),
      supabase.from("profiles").select("id, created_at"),
      supabase.from("casino_wallets").select("user_id, total_deposited, total_wagered"),
      supabase.from("casino_transactions").select("user_id, type, created_at").eq("type", "deposit"),
    ]);

    const bets = betsRes.data || [];
    const profiles = profilesRes.data || [];
    const wallets = walletsRes.data || [];
    const deposits = depositsRes.data || [];

    // ── Player Retention (last 7 days) ──
    const now = new Date();
    const retentionData: any[] = [];
    for (let i = 6; i >= 0; i--) {
      const day = new Date(now.getTime() - i * 86400000);
      const dayStr = day.toISOString().slice(0, 10);
      const dayBets = bets.filter(b => (b.created_at || "").startsWith(dayStr));
      const uniquePlayers = new Set(dayBets.map(b => b.user_id)).size;
      const newUsers = profiles.filter(p => (p.created_at || "").startsWith(dayStr)).length;
      retentionData.push({
        date: dayStr.slice(5),
        activePlayers: uniquePlayers,
        newUsers,
      });
    }
    setRetention(retentionData);

    // ── Game Popularity ──
    const gameCounts: Record<string, { bets: number; volume: number }> = {};
    bets.forEach(b => {
      if (!gameCounts[b.game_type]) gameCounts[b.game_type] = { bets: 0, volume: 0 };
      gameCounts[b.game_type].bets++;
    });
    const popData = Object.entries(gameCounts)
      .map(([game, data]) => ({ game, bets: data.bets, color: GAME_COLORS[game] || "#888" }))
      .sort((a, b) => b.bets - a.bets);
    setGamePopularity(popData);

    // ── Deposit Funnel ──
    const totalUsers = profiles.length;
    const usersWithWallet = wallets.length;
    const usersWithDeposit = new Set(wallets.filter(w => (w.total_deposited || 0) > 0).map(w => w.user_id)).size;
    const usersWhoPlayed = new Set(bets.map(b => b.user_id)).size;
    setDepositFunnel([
      { stage: "Registered", value: totalUsers, fill: "#3B82F6" },
      { stage: "Wallet Created", value: usersWithWallet, fill: "#8B5CF6" },
      { stage: "Deposited", value: usersWithDeposit, fill: "#F59E0B" },
      { stage: "Placed Bet", value: usersWhoPlayed, fill: "#10B981" },
    ]);

    // ── Peak Hours Heatmap (7 days × 24 hours) ──
    const heatData: number[][] = DAYS.map(() => Array(24).fill(0));
    bets.forEach(b => {
      if (!b.created_at) return;
      const d = new Date(b.created_at);
      const dayIndex = (d.getDay() + 6) % 7; // Mon=0
      const hour = d.getHours();
      heatData[dayIndex][hour]++;
    });
    setHeatmap(heatData);

    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const ch = supabase
      .channel("admin-analytics-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "casino_bets" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "casino_wallets" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "casino_transactions" }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-white/20" />
      </div>
    );
  }

  const maxHeat = Math.max(1, ...heatmap.flat());

  return (
    <div className="space-y-6">
      {/* Summary stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Active Today", value: retention[retention.length - 1]?.activePlayers || 0, icon: Users, color: "casino-gold-text" },
          { label: "Top Game", value: gamePopularity[0]?.game || "—", icon: Gamepad2, color: "casino-neon-text" },
          { label: "Funnel Conversion", value: depositFunnel.length >= 4 && depositFunnel[0].value > 0 ? `${((depositFunnel[3].value / depositFunnel[0].value) * 100).toFixed(1)}%` : "0%", icon: TrendingUp, color: "casino-gold-text" },
          { label: "Peak Hour", value: (() => { let maxH = 0, maxV = 0; heatmap.forEach(day => day.forEach((v, h) => { if (v > maxV) { maxV = v; maxH = h; } })); return `${maxH}:00`; })(), icon: Clock, color: "text-cyan-400" },
        ].map((s, i) => (
          <div key={i} className="rounded-xl p-4 border" style={cardStyle}>
            <div className="flex items-center gap-2 mb-2">
              <s.icon className={`h-4 w-4 ${s.color}`} />
              <span className="text-[10px] uppercase tracking-widest text-white/30">{s.label}</span>
            </div>
            <div className={`text-xl font-bold ${s.color} capitalize`}>{s.value}</div>
          </div>
        ))}
      </div>

      {/* Charts row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Player Retention */}
        <div className="rounded-xl p-4 border" style={cardStyle}>
          <h3 className="text-xs font-bold text-white/60 uppercase tracking-widest mb-4">Player Retention (7d)</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={retention}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis dataKey="date" stroke="rgba(255,255,255,0.2)" fontSize={10} />
                <YAxis stroke="rgba(255,255,255,0.2)" fontSize={10} />
                <Tooltip contentStyle={tooltipStyle} />
                <Line type="monotone" dataKey="activePlayers" stroke="hsl(45,100%,60%)" strokeWidth={2} dot={{ r: 3, fill: "hsl(45,100%,60%)" }} name="Active Players" />
                <Line type="monotone" dataKey="newUsers" stroke="#3B82F6" strokeWidth={2} dot={{ r: 3, fill: "#3B82F6" }} name="New Users" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Game Popularity */}
        <div className="rounded-xl p-4 border" style={cardStyle}>
          <h3 className="text-xs font-bold text-white/60 uppercase tracking-widest mb-4">Game Popularity Ranking</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={gamePopularity} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis type="number" stroke="rgba(255,255,255,0.2)" fontSize={10} />
                <YAxis type="category" dataKey="game" stroke="rgba(255,255,255,0.2)" fontSize={10} width={60} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="bets" radius={[0, 4, 4, 0]} name="Total Bets">
                  {gamePopularity.map((entry, i) => (
                    <Cell key={i} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Deposit Funnel */}
        <div className="rounded-xl p-4 border" style={cardStyle}>
          <h3 className="text-xs font-bold text-white/60 uppercase tracking-widest mb-4">Deposit Funnel</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={depositFunnel}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                <XAxis dataKey="stage" stroke="rgba(255,255,255,0.2)" fontSize={10} />
                <YAxis stroke="rgba(255,255,255,0.2)" fontSize={10} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="value" radius={[4, 4, 0, 0]} name="Users">
                  {depositFunnel.map((entry, i) => (
                    <Cell key={i} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Peak Hours Heatmap */}
        <div className="rounded-xl p-4 border" style={cardStyle}>
          <h3 className="text-xs font-bold text-white/60 uppercase tracking-widest mb-4">Peak Hours Heatmap</h3>
          <div className="overflow-x-auto">
            {/* Hour labels */}
            <div className="flex items-center mb-1 pl-10">
              {HOURS.filter(h => h % 3 === 0).map(h => (
                <div key={h} className="text-[8px] text-white/20" style={{ width: `${100/8}%`, textAlign: "center" }}>
                  {h}:00
                </div>
              ))}
            </div>
            {/* Grid */}
            <div className="space-y-[2px]">
              {DAYS.map((day, di) => (
                <div key={day} className="flex items-center gap-1">
                  <span className="text-[9px] text-white/30 w-8 text-right">{day}</span>
                  <div className="flex flex-1 gap-[1px]">
                    {HOURS.map(h => {
                      const val = heatmap[di]?.[h] || 0;
                      const intensity = val / maxHeat;
                      return (
                        <div
                          key={h}
                          className="flex-1 rounded-[2px] min-h-[14px] transition-colors"
                          style={{
                            backgroundColor: intensity === 0
                              ? "rgba(255,255,255,0.02)"
                              : `hsla(45, 100%, 60%, ${0.1 + intensity * 0.8})`,
                          }}
                          title={`${day} ${h}:00 — ${val} bets`}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            {/* Legend */}
            <div className="flex items-center justify-end gap-2 mt-3">
              <span className="text-[8px] text-white/20">Low</span>
              <div className="flex gap-[1px]">
                {[0.1, 0.3, 0.5, 0.7, 0.9].map(v => (
                  <div key={v} className="w-3 h-3 rounded-[2px]" style={{ backgroundColor: `hsla(45, 100%, 60%, ${v})` }} />
                ))}
              </div>
              <span className="text-[8px] text-white/20">High</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
