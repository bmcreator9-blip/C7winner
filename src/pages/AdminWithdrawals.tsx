import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, RefreshCw, Loader2, CheckCircle2, XCircle, Ban, Clock, AlertTriangle, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { invokeAdmin } from "@/lib/adminApi";
import { toast } from "sonner";

interface PayoutRow {
  id: string; user_id: string; user_email: string | null; method: string;
  amount_usd: number; fee_usd: number; net_usd: number; destination: any;
  status: string; tx_reference: string | null; flagged_reason: string | null;
  review_note: string | null; created_at: string;
}
interface CryptoRow {
  id: string; user_id: string; user_email: string | null; chain: string;
  to_address: string; amount: number; fee: number; net_amount: number;
  status: string; tx_hash: string | null; created_at: string; tx_code: string | null;
}

const TONE: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-200 ring-amber-500/30",
  processing: "bg-sky-500/15 text-sky-200 ring-sky-500/30",
  completed: "bg-emerald-500/15 text-emerald-200 ring-emerald-500/30",
  rejected: "bg-rose-500/15 text-rose-200 ring-rose-500/30",
  cancelled: "bg-white/5 text-white/50 ring-white/10",
};

export default function AdminWithdrawals() {
  const [tab, setTab] = useState<"fiat" | "crypto">("fiat");
  const [statusFilter, setStatusFilter] = useState<string>("pending");
  const [data, setData] = useState<{ counts: any; intents: PayoutRow[]; crypto: CryptoRow[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    const { data: res, error } = await invokeAdmin("admin-payouts", {
      action: "list", status: statusFilter, limit: 200,
    });
    if (error) toast.error(error.message);
    else setData(res as any);
    setLoading(false);
  }, [statusFilter]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const resolve = async (id: string, sub: "approve" | "complete" | "reject") => {
    let tx: string | null = null;
    let reason: string | null = null;
    if (sub === "complete") {
      tx = prompt("Payout reference / transaction ID (optional):");
    } else if (sub === "reject") {
      reason = prompt("Reason for rejection:");
      if (!reason) return;
    }
    setActing(id);
    const { data: res, error } = await invokeAdmin("admin-payouts", {
      action: "resolve", id, sub_action: sub, tx_reference: tx, reason,
    });
    setActing(null);
    if (error || (res as any)?.error) toast.error((res as any)?.error || error?.message || "Failed");
    else { toast.success(`Marked ${sub}`); fetchData(); }
  };

  const cryptoResolve = async (id: string, markFailed: boolean) => {
    let txHash: string | null = null;
    let reason: string | null = null;
    if (markFailed) {
      reason = prompt("Reason for failing this withdrawal (refunds user):");
      if (!reason) return;
    } else {
      txHash = prompt("On-chain tx hash (leave blank to auto-generate):") || null;
    }
    setActing(id);
    const { data: res, error } = await invokeAdmin("admin-payouts", {
      action: "crypto_resolve", id, tx_hash: txHash, mark_failed: markFailed, reason,
    });
    setActing(null);
    if (error || (res as any)?.error) toast.error((res as any)?.error || error?.message || "Failed");
    else { toast.success(markFailed ? "Refunded" : "Completed"); fetchData(); }
  };

  const counts = data?.counts ?? {};

  return (
    <div className="admin-live-shell min-h-screen text-white">
      <header className="sticky top-0 z-20 backdrop-blur-xl bg-black/40 border-b border-white/[0.06]">
        <div className="max-w-[1600px] mx-auto px-5 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link to="/admin" className="text-white/40 hover:text-white/80"><ArrowLeft className="h-4 w-4" /></Link>
            <div>
              <p className="text-[10px] uppercase tracking-[0.3em] text-emerald-300/70">Withdrawals</p>
              <h1 className="text-xl font-bold flex items-center gap-2"><Wallet className="h-5 w-5 text-emerald-300" /> Payout Queue</h1>
            </div>
          </div>
          <button onClick={fetchData} disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 text-xs disabled:opacity-50">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Refresh
          </button>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto px-5 py-6 space-y-5">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {(["pending","processing","completed","rejected","cancelled"] as const).map((k) => (
            <div key={k} className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
              <div className="text-[10px] uppercase tracking-[0.2em] text-white/40">{k}</div>
              <div className="text-3xl font-bold mt-1">{counts[k] ?? 0}</div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1.5">
            {(["fiat","crypto"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)}
                className={`px-3 py-1.5 rounded-md text-xs border ${tab===t?"bg-white/10 border-white/30 text-white":"bg-white/[0.02] border-white/10 text-white/60"}`}>
                {t === "fiat" ? "PayPal/UPI/Bank" : "Crypto"}
              </button>
            ))}
          </div>
          <div className="ml-auto flex gap-1.5">
            {["all","pending","processing","completed","rejected","cancelled"].map((s) => (
              <button key={s} onClick={() => setStatusFilter(s)}
                className={`px-2.5 py-1.5 rounded-md text-[11px] border ${statusFilter===s?"bg-white/10 border-white/30 text-white":"bg-white/[0.02] border-white/10 text-white/60"}`}>
                {s}
              </button>
            ))}
          </div>
        </div>

        {tab === "fiat" ? (
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-white/[0.03] text-[10px] uppercase tracking-[0.18em] text-white/40">
                <tr>
                  <th className="text-left px-3 py-2.5">Status</th>
                  <th className="text-left px-3 py-2.5">Method</th>
                  <th className="text-left px-3 py-2.5">User</th>
                  <th className="text-left px-3 py-2.5">Destination</th>
                  <th className="text-right px-3 py-2.5">Amount</th>
                  <th className="text-left px-3 py-2.5">Flag / Note</th>
                  <th className="text-left px-3 py-2.5">Created</th>
                  <th className="text-right px-3 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(data?.intents ?? []).length === 0 && !loading && (
                  <tr><td colSpan={8} className="text-center py-12 text-white/40">No payouts.</td></tr>
                )}
                {(data?.intents ?? []).map((r) => {
                  const dest = r.destination?.email || r.destination?.upi_id || r.destination?.account_number || "—";
                  return (
                    <tr key={r.id} className="border-t border-white/[0.04]">
                      <td className="px-3 py-2.5"><span className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] ring-1 ${TONE[r.status]}`}><Clock className="h-3 w-3" />{r.status}</span></td>
                      <td className="px-3 py-2.5 uppercase text-[12px]">{r.method}</td>
                      <td className="px-3 py-2.5"><div className="text-[12px] truncate max-w-[200px]">{r.user_email ?? "—"}</div><div className="text-[10px] font-mono text-white/30 truncate max-w-[200px]">{r.user_id}</div></td>
                      <td className="px-3 py-2.5 font-mono text-[11px] truncate max-w-[220px]">{String(dest)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums"><div className="font-semibold">${r.amount_usd.toFixed(2)}</div><div className="text-[10px] text-white/50">net ${r.net_usd?.toFixed(2)}</div></td>
                      <td className="px-3 py-2.5 text-[11px] text-white/60 max-w-[200px]">{r.flagged_reason && <div className="text-amber-300/90 flex items-center gap-1"><AlertTriangle className="h-3 w-3" />{r.flagged_reason}</div>}{r.review_note && <div className="text-white/50 break-words">{r.review_note}</div>}</td>
                      <td className="px-3 py-2.5 text-[11px] text-white/50 whitespace-nowrap">{new Date(r.created_at).toLocaleString()}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {r.status === "pending" && (
                            <button onClick={() => resolve(r.id, "approve")} disabled={acting === r.id} className="px-2 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-200 text-[11px] disabled:opacity-50">{acting===r.id?<Loader2 className="h-3 w-3 animate-spin" />:"Approve"}</button>
                          )}
                          {(r.status === "pending" || r.status === "processing") && (
                            <button onClick={() => resolve(r.id, "complete")} disabled={acting === r.id} className="px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 text-[11px] disabled:opacity-50"><CheckCircle2 className="h-3 w-3 inline" /> Complete</button>
                          )}
                          {r.status === "pending" && (
                            <button onClick={() => resolve(r.id, "reject")} disabled={acting === r.id} className="px-2 py-1 rounded-md bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-200 text-[11px] disabled:opacity-50"><XCircle className="h-3 w-3 inline" /> Reject</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-white/[0.03] text-[10px] uppercase tracking-[0.18em] text-white/40">
                <tr>
                  <th className="text-left px-3 py-2.5">Status</th>
                  <th className="text-left px-3 py-2.5">Chain</th>
                  <th className="text-left px-3 py-2.5">User</th>
                  <th className="text-left px-3 py-2.5">To address</th>
                  <th className="text-right px-3 py-2.5">Amount</th>
                  <th className="text-left px-3 py-2.5">Created</th>
                  <th className="text-right px-3 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(data?.crypto ?? []).filter((c) => statusFilter === "all" || c.status === statusFilter).map((c) => (
                  <tr key={c.id} className="border-t border-white/[0.04]">
                    <td className="px-3 py-2.5"><span className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] ring-1 ${TONE[c.status] ?? TONE.pending}`}>{c.status}</span></td>
                    <td className="px-3 py-2.5">{c.chain}</td>
                    <td className="px-3 py-2.5"><div className="text-[12px] truncate max-w-[200px]">{c.user_email ?? "—"}</div></td>
                    <td className="px-3 py-2.5 font-mono text-[11px] truncate max-w-[260px]">{c.to_address}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums"><div className="font-semibold">{c.amount} USDT</div><div className="text-[10px] text-white/50">net {c.net_amount}</div></td>
                    <td className="px-3 py-2.5 text-[11px] text-white/50 whitespace-nowrap">{new Date(c.created_at).toLocaleString()}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1.5">
                        {(c.status === "pending" || c.status === "processing") && (
                          <>
                            <button onClick={() => cryptoResolve(c.id, false)} disabled={acting === c.id} className="px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 text-[11px] disabled:opacity-50">{acting===c.id?<Loader2 className="h-3 w-3 animate-spin" />:<><CheckCircle2 className="h-3 w-3 inline" /> Complete</>}</button>
                            <button onClick={() => cryptoResolve(c.id, true)} disabled={acting === c.id} className="px-2 py-1 rounded-md bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-200 text-[11px] disabled:opacity-50"><Ban className="h-3 w-3 inline" /> Refund</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
