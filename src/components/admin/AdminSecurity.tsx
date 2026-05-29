import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Shield, AlertTriangle, Ban, Plus, Trash2, Search, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const cardStyle = { background: "#0f0f1a", borderColor: "hsl(45,100%,60%,0.1)" };
const inputStyle = { background: "#050510", border: "1px solid rgba(255,255,255,0.06)", color: "white" };

export default function AdminSecurity() {
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [ipList, setIpList] = useState<any[]>([]);
  const [newIp, setNewIp] = useState("");
  const [newReason, setNewReason] = useState("");
  const [logSearch, setLogSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [addingIp, setAddingIp] = useState(false);
  const [enforce2FA, setEnforce2FA] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [logsRes, ipRes] = await Promise.all([
      supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(200),
      supabase.from("ip_blocklist").select("*").order("created_at", { ascending: false }),
    ]);
    setAuditLogs(logsRes.data || []);
    setIpList(ipRes.data || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Suspicious activity: multiple failed events from same user/IP in short time
  const suspiciousAlerts = (() => {
    const alerts: { type: string; detail: string; count: number; time: string }[] = [];
    const failedByUser: Record<string, any[]> = {};
    const failedByIp: Record<string, any[]> = {};

    auditLogs.forEach(log => {
      const eventLower = (log.event_type || "").toLowerCase();
      if (eventLower.includes("fail") || eventLower.includes("denied") || eventLower.includes("error") || eventLower.includes("suspicious")) {
        if (log.user_id) {
          if (!failedByUser[log.user_id]) failedByUser[log.user_id] = [];
          failedByUser[log.user_id].push(log);
        }
        if (log.ip_address) {
          if (!failedByIp[log.ip_address]) failedByIp[log.ip_address] = [];
          failedByIp[log.ip_address].push(log);
        }
      }
    });

    Object.entries(failedByUser).forEach(([userId, logs]) => {
      if (logs.length >= 3) {
        alerts.push({
          type: "user",
          detail: `User ${userId.slice(0, 8)}... — ${logs.length} failed events`,
          count: logs.length,
          time: logs[0].created_at,
        });
      }
    });

    Object.entries(failedByIp).forEach(([ip, logs]) => {
      if (logs.length >= 3) {
        alerts.push({
          type: "ip",
          detail: `IP ${ip} — ${logs.length} failed events`,
          count: logs.length,
          time: logs[0].created_at,
        });
      }
    });

    return alerts.sort((a, b) => b.count - a.count).slice(0, 10);
  })();

  const filteredLogs = auditLogs.filter(l =>
    !logSearch ||
    (l.event_type || "").toLowerCase().includes(logSearch.toLowerCase()) ||
    (l.ip_address || "").includes(logSearch) ||
    (l.user_id || "").includes(logSearch)
  );

  const handleAddIp = async () => {
    if (!newIp.trim()) return;
    setAddingIp(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from("ip_blocklist").insert({
        ip_address: newIp.trim(),
        reason: newReason.trim() || null,
        blocked_by: user?.id || null,
      });
      if (error) throw error;
      toast.success(`IP ${newIp} blocked`);
      setNewIp("");
      setNewReason("");
      load();
    } catch (e: any) {
      toast.error(e.message);
    }
    setAddingIp(false);
  };

  const handleRemoveIp = async (id: string, ip: string) => {
    const { error } = await supabase.from("ip_blocklist").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    toast.success(`IP ${ip} unblocked`);
    load();
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-white/20" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Total Audit Events", value: auditLogs.length, icon: Shield, color: "casino-gold-text" },
          { label: "Suspicious Alerts", value: suspiciousAlerts.length, icon: AlertTriangle, color: suspiciousAlerts.length > 0 ? "text-red-400" : "text-emerald-400" },
          { label: "Blocked IPs", value: ipList.length, icon: Ban, color: "text-orange-400" },
          { label: "2FA Enforcement", value: enforce2FA ? "ON" : "OFF", icon: Shield, color: enforce2FA ? "text-emerald-400" : "text-white/40" },
        ].map((s, i) => (
          <div key={i} className="rounded-xl p-4 border" style={cardStyle}>
            <div className="flex items-center gap-2 mb-2">
              <s.icon className={`h-4 w-4 ${s.color}`} />
              <span className="text-[10px] uppercase tracking-widest text-white/30">{s.label}</span>
            </div>
            <div className={`text-xl font-bold ${s.color}`}>{s.value}</div>
          </div>
        ))}
      </div>

      {/* 2FA Enforcement Toggle */}
      <div className="rounded-xl border p-5" style={cardStyle}>
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-white">2FA Enforcement</h3>
            <p className="text-xs text-white/30 mt-1">Require all users to enable two-factor authentication before placing bets</p>
          </div>
          <Switch checked={enforce2FA} onCheckedChange={setEnforce2FA} />
        </div>
      </div>

      {/* Suspicious Activity Alerts */}
      <div className="rounded-xl border overflow-hidden" style={cardStyle}>
        <div className="px-4 py-3 border-b border-white/[0.06] flex items-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5 text-red-400" />
          <h3 className="text-xs font-bold text-white/60 uppercase tracking-widest">Suspicious Activity Alerts</h3>
        </div>
        {suspiciousAlerts.length === 0 ? (
          <div className="p-8 text-center text-white/20 text-xs">No suspicious activity detected</div>
        ) : (
          <div className="divide-y divide-white/[0.04]">
            {suspiciousAlerts.map((alert, i) => (
              <div key={i} className="px-4 py-3 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${
                    alert.type === "ip" ? "bg-orange-500/10" : "bg-red-500/10"
                  }`}>
                    {alert.type === "ip" ? <Ban className="h-4 w-4 text-orange-400" /> : <AlertTriangle className="h-4 w-4 text-red-400" />}
                  </div>
                  <div>
                    <p className="text-xs text-white/80">{alert.detail}</p>
                    <p className="text-[10px] text-white/20">{alert.time ? new Date(alert.time).toLocaleString() : "—"}</p>
                  </div>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500/10 text-red-400">
                  {alert.count} events
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* IP Blocklist */}
      <div className="rounded-xl border overflow-hidden" style={cardStyle}>
        <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Ban className="h-3.5 w-3.5 text-orange-400" />
            <h3 className="text-xs font-bold text-white/60 uppercase tracking-widest">IP Blocklist</h3>
          </div>
        </div>

        {/* Add IP form */}
        <div className="p-4 border-b border-white/[0.04] flex flex-wrap gap-2 items-end">
          <Input
            value={newIp}
            onChange={e => setNewIp(e.target.value)}
            placeholder="IP address (e.g. 192.168.1.1)"
            className="flex-1 min-w-[180px] text-xs h-9"
            style={inputStyle}
          />
          <Input
            value={newReason}
            onChange={e => setNewReason(e.target.value)}
            placeholder="Reason (optional)"
            className="flex-1 min-w-[150px] text-xs h-9"
            style={inputStyle}
          />
          <Button
            size="sm"
            onClick={handleAddIp}
            disabled={addingIp || !newIp.trim()}
            className="text-xs h-9 casino-gold-gradient text-black font-bold"
          >
            {addingIp ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Block IP
          </Button>
        </div>

        {/* IP list */}
        <div className="divide-y divide-white/[0.04]">
          {ipList.length === 0 ? (
            <div className="p-8 text-center text-white/20 text-xs">No blocked IPs</div>
          ) : (
            ipList.map(ip => (
              <div key={ip.id} className="px-4 py-3 flex items-center justify-between">
                <div>
                  <span className="text-xs font-mono text-white/80">{ip.ip_address}</span>
                  {ip.reason && <span className="text-[10px] text-white/30 ml-3">— {ip.reason}</span>}
                  <p className="text-[10px] text-white/15">{ip.created_at ? new Date(ip.created_at).toLocaleString() : ""}</p>
                </div>
                <button
                  onClick={() => handleRemoveIp(ip.id, ip.ip_address)}
                  className="p-1.5 rounded hover:bg-red-500/10 text-white/20 hover:text-red-400 transition-colors"
                  title="Unblock"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Audit Logs */}
      <div className="rounded-xl border overflow-hidden" style={cardStyle}>
        <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="h-3.5 w-3.5 casino-gold-text" />
            <h3 className="text-xs font-bold text-white/60 uppercase tracking-widest">Audit Logs</h3>
          </div>
          <div className="relative w-48">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3 w-3 text-white/20" />
            <input
              value={logSearch}
              onChange={e => setLogSearch(e.target.value)}
              placeholder="Search logs..."
              className="w-full pl-8 pr-3 py-1.5 rounded text-[10px] text-white placeholder:text-white/20 focus:outline-none"
              style={inputStyle}
            />
          </div>
        </div>
        <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0" style={{ background: "#0f0f1a" }}>
              <tr className="text-white/25 border-b border-white/[0.04]">
                <th className="text-left p-3">Event</th>
                <th className="text-left p-3">User</th>
                <th className="text-left p-3">IP</th>
                <th className="text-left p-3">Details</th>
                <th className="text-right p-3">Time</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.slice(0, 100).map((log, i) => (
                <tr key={log.id} className={`border-b border-white/[0.03] ${i % 2 === 0 ? "" : "bg-white/[0.01]"}`}>
                  <td className="p-3">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      (log.event_type || "").toLowerCase().includes("fail") || (log.event_type || "").toLowerCase().includes("denied")
                        ? "bg-red-500/10 text-red-400"
                        : (log.event_type || "").toLowerCase().includes("login") || (log.event_type || "").toLowerCase().includes("auth")
                        ? "bg-blue-500/10 text-blue-400"
                        : "bg-white/5 text-white/40"
                    }`}>
                      {log.event_type}
                    </span>
                  </td>
                  <td className="p-3 text-white/40 font-mono">{log.user_id ? log.user_id.slice(0, 8) + "..." : "—"}</td>
                  <td className="p-3 text-white/30 font-mono">{log.ip_address || "—"}</td>
                  <td className="p-3 text-white/20 max-w-[200px] truncate">{log.event_details ? JSON.stringify(log.event_details).slice(0, 60) : "—"}</td>
                  <td className="p-3 text-right text-white/20">{log.created_at ? new Date(log.created_at).toLocaleString() : "—"}</td>
                </tr>
              ))}
              {filteredLogs.length === 0 && (
                <tr><td colSpan={5} className="p-8 text-center text-white/20">No audit logs found</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2 border-t border-white/[0.04] text-[10px] text-white/20">
          Showing {Math.min(filteredLogs.length, 100)} of {filteredLogs.length} logs
        </div>
      </div>
    </div>
  );
}
