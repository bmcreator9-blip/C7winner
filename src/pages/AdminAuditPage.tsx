import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, FileText, Loader2, Search, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Log {
  id: string; user_id: string | null; event_type: string;
  event_details: any; amount: number | null; source: string | null;
  ip_address: string | null; created_at: string;
}

export default function AdminAuditPage() {
  const [logs, setLogs] = useState<Log[]>([]);
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Log | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc("admin_list_audit_logs", { p_event_filter: filter || null, p_limit: 200 });
    if (error) toast.error(error.message);
    setLogs(((data as Log[]) ?? []));
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const sevColor = (e: string) => {
    if (/(fail|error|reject|force)/i.test(e)) return "text-red-300 bg-red-500/10";
    if (/(admin_|withdraw|payout)/i.test(e)) return "text-amber-300 bg-amber-500/10";
    if (/(won|deposit|credit)/i.test(e)) return "text-emerald-300 bg-emerald-500/10";
    return "text-cyan-300 bg-cyan-500/10";
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white pb-20">
      <header className="sticky top-0 z-20 bg-slate-950/95 backdrop-blur border-b border-emerald-500/20">
        <div className="flex items-center gap-3 px-4 py-3 max-w-6xl mx-auto">
          <Link to="/admin" className="p-2 -ml-2 rounded-lg hover:bg-white/5"><ArrowLeft className="h-5 w-5" /></Link>
          <h1 className="text-lg font-bold flex items-center gap-2"><FileText className="h-5 w-5 text-emerald-400" /> Audit Logs</h1>
          <button onClick={load} className="ml-auto p-2 rounded-lg hover:bg-white/5"><RefreshCw className="h-4 w-4" /></button>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 py-4 space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key === "Enter" && load()}
            placeholder="Filter by event_type (e.g. withdraw, admin_, login)"
            className="w-full rounded-xl bg-white/5 border border-white/10 pl-9 pr-3 py-2 text-sm outline-none focus:border-emerald-500/40" />
        </div>

        {loading ? <Loader2 className="h-6 w-6 animate-spin mx-auto mt-12 text-white/40" /> : (
          <div className="overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full text-sm">
              <thead className="bg-white/5 text-left">
                <tr>
                  <th className="px-3 py-2">Time</th>
                  <th className="px-3 py-2">Event</th>
                  <th className="px-3 py-2">User</th>
                  <th className="px-3 py-2">Amount</th>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id} className="border-t border-white/5 hover:bg-white/[0.02]">
                    <td className="px-3 py-2 text-xs whitespace-nowrap text-white/70">{new Date(l.created_at).toLocaleString()}</td>
                    <td className="px-3 py-2">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-mono ${sevColor(l.event_type)}`}>{l.event_type}</span>
                    </td>
                    <td className="px-3 py-2 text-xs font-mono text-white/60">{l.user_id?.slice(0, 8) ?? "—"}</td>
                    <td className="px-3 py-2 font-mono text-xs">{l.amount != null ? `$${Number(l.amount).toFixed(2)}` : "—"}</td>
                    <td className="px-3 py-2 text-xs text-white/50">{l.source ?? "—"}</td>
                    <td className="px-3 py-2"><button onClick={() => setOpen(l)} className="text-emerald-300 text-xs hover:underline">View</button></td>
                  </tr>
                ))}
                {logs.length === 0 && <tr><td colSpan={6} className="text-center py-8 text-white/50">No logs</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setOpen(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-2xl bg-slate-900 border border-emerald-500/30 p-5 space-y-3 max-h-[80vh] overflow-auto">
            <h2 className="font-bold">{open.event_type}</h2>
            <div className="text-xs text-white/60">{new Date(open.created_at).toLocaleString()}</div>
            <div className="text-xs font-mono text-white/60">user: {open.user_id ?? "system"}</div>
            {open.ip_address && <div className="text-xs font-mono text-white/60">ip: {open.ip_address}</div>}
            <pre className="rounded-lg bg-black/50 border border-white/10 p-3 text-[11px] overflow-auto">
{JSON.stringify(open.event_details ?? {}, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
