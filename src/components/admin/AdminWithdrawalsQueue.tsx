import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { invokeAdminCasino } from "@/lib/adminApi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Loader2, Check, X, Wallet, RefreshCw, ExternalLink, Zap } from "lucide-react";

const EXPLORERS: Record<string, string> = {
  TRC20: "https://tronscan.org/#/transaction/",
  ERC20: "https://etherscan.io/tx/",
  BEP20: "https://bscscan.com/tx/",
  BTC: "https://mempool.space/tx/",
};

interface Withdrawal {
  id: string;
  tx_code: string;
  user_id: string;
  chain: string;
  to_address: string;
  amount: number;
  fee: number;
  net_amount: number | null;
  status: string;
  tx_hash: string | null;
  review_note: string | null;
  created_at: string;
  processed_at: string | null;
}

export default function AdminWithdrawalsQueue() {
  const [items, setItems] = useState<Withdrawal[]>([]);
  const [filter, setFilter] = useState<"pending" | "processing" | "completed" | "rejected" | "all">("pending");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Withdrawal | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase.from("crypto_withdrawals").select("*").order("created_at", { ascending: false }).limit(200);
    if (filter !== "all") q = q.eq("status", filter);
    const { data, error } = await q;
    if (error) toast.error(error.message);
    setItems((data ?? []) as Withdrawal[]);
    setLoading(false);
  }, [filter]);

  useEffect(() => {
    load();
    const ch = supabase
      .channel("admin-withdrawals-queue")
      .on("postgres_changes", { event: "*", schema: "public", table: "crypto_withdrawals" }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);

  const approve = async (w: Withdrawal) => {
    if (!confirm(`Approve withdrawal of $${w.amount} to ${w.to_address}?`)) return;
    setBusyId(w.id);
    try {
      const { data, error } = await invokeAdminCasino<{ success?: boolean; error?: string }>({
        action: "approve_withdrawal", withdrawal_id: w.id,
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Approve failed");
      toast.success("Withdrawal approved & marked completed");
      load();
    } catch (e: any) { toast.error(e.message); }
    setBusyId(null);
  };

  const reject = async () => {
    if (!rejectTarget) return;
    setBusyId(rejectTarget.id);
    try {
      const { data, error } = await invokeAdminCasino<{ success?: boolean; error?: string }>({
        action: "reject_withdrawal", withdrawal_id: rejectTarget.id, reason: rejectReason.trim() || "Rejected by admin",
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Reject failed");
      toast.success("Withdrawal rejected & user balance refunded");
      setRejectTarget(null); setRejectReason("");
      load();
    } catch (e: any) { toast.error(e.message); }
    setBusyId(null);
  };

  const forceComplete = async (w: Withdrawal) => {
    const txHash = prompt(
      `Force-complete stuck withdrawal #${w.tx_code}?\n` +
      `Amount: $${w.amount} on ${w.chain} → ${w.to_address.slice(0, 10)}…${w.to_address.slice(-6)}\n\n` +
      "Optional: paste the actual on-chain tx hash (leave blank to mark with a manual_ tag).\n" +
      "Press Cancel to abort.",
      ""
    );
    if (txHash === null) return;
    setBusyId(w.id);
    try {
      const { data, error } = await invokeAdminCasino<{ success?: boolean; error?: string; tx_hash?: string }>({
        action: "force_complete_withdrawal", withdrawal_id: w.id, tx_hash: txHash.trim() || null,
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Force complete failed");
      toast.success(`Withdrawal marked completed (${data?.tx_hash?.slice(0, 14)}…)`);
      load();
    } catch (e: any) { toast.error(e.message); }
    setBusyId(null);
  };

  const forceFail = async (w: Withdrawal) => {
    const reason = prompt(`Force-fail withdrawal #${w.tx_code} and refund $${w.amount} to the user?\nEnter a reason (will be visible to the user):`, "Manual override — payout failed");
    if (!reason) return;
    setBusyId(w.id);
    try {
      const { data, error } = await invokeAdminCasino<{ success?: boolean; error?: string }>({
        action: "force_complete_withdrawal", withdrawal_id: w.id, mark_failed: true, reason,
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Force fail failed");
      toast.success("Withdrawal force-failed & user refunded");
      load();
    } catch (e: any) { toast.error(e.message); }
    setBusyId(null);
  };

  const pendingCount = items.filter(i => i.status === "pending").length;
  const totalPending = items.filter(i => i.status === "pending").reduce((s, i) => s + Number(i.amount), 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Wallet className="h-5 w-5 text-amber-400" /> User Withdrawals
          </h2>
          <p className="text-xs text-white/50 mt-1">
            {pendingCount} pending · ${totalPending.toFixed(2)} awaiting review
          </p>
        </div>
        <div className="flex items-center gap-2">
          {(["pending", "processing", "completed", "rejected", "all"] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={`text-[11px] uppercase tracking-wider px-3 py-1.5 rounded-md font-semibold transition ${
                filter === f ? "bg-white/10 text-white" : "text-white/40 hover:text-white/70"
              }`}>{f}</button>
          ))}
          <Button size="sm" variant="outline" onClick={load} className="border-white/10 text-white/70">
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="rounded-2xl border border-white/[0.06] overflow-hidden" style={{ background: "#0a0a1a" }}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-white/40 text-[10px] uppercase tracking-wider border-b border-white/[0.06]">
                <th className="text-left p-3">Ref</th>
                <th className="text-left p-3">User</th>
                <th className="text-left p-3">Chain</th>
                <th className="text-left p-3">Address</th>
                <th className="text-right p-3">Amount</th>
                <th className="text-right p-3">Net</th>
                <th className="text-center p-3">Status</th>
                <th className="text-left p-3">Tx / Note</th>
                <th className="text-right p-3">Age</th>
                <th className="text-right p-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={10} className="p-10 text-center text-white/30">Loading…</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={10} className="p-10 text-center text-white/30">No {filter !== "all" ? filter : ""} withdrawals</td></tr>
              ) : items.map(w => {
                const age = Math.floor((Date.now() - new Date(w.created_at).getTime()) / 60000);
                const stale = age > 30 && w.status === "pending";
                return (
                  <tr key={w.id} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                    <td className="p-3 font-mono text-[11px] text-cyan-300/90 whitespace-nowrap" title={w.tx_code}>{w.tx_code}</td>
                    <td className="p-3 font-mono text-[11px] text-white/50">{w.user_id.slice(0, 6)}…{w.user_id.slice(-4)}</td>
                    <td className="p-3 text-white/80 text-[11px] uppercase">{w.chain}</td>
                    <td className="p-3 font-mono text-[11px] text-white/40" title={w.to_address}>
                      {w.to_address.slice(0, 8)}…{w.to_address.slice(-6)}
                    </td>
                    <td className="p-3 text-right font-mono font-bold text-white">${Number(w.amount).toFixed(2)}</td>
                    <td className="p-3 text-right font-mono text-white/70">${Number(w.net_amount ?? w.amount - w.fee).toFixed(2)}</td>
                    <td className="p-3 text-center">
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        w.status === "completed" ? "bg-emerald-500/15 text-emerald-300" :
                        w.status === "processing" ? "bg-cyan-500/15 text-cyan-300" :
                        w.status === "rejected" ? "bg-yellow-500/15 text-yellow-300" :
                        "bg-amber-500/15 text-amber-300"
                      }`}>{w.status}</span>
                    </td>
                    <td className="p-3 text-[11px]">
                      {w.tx_hash ? (
                        <a href={`${EXPLORERS[w.chain] || "#"}${w.tx_hash}`} target="_blank" rel="noopener noreferrer"
                          className="text-cyan-300 hover:underline font-mono inline-flex items-center gap-1">
                          {w.tx_hash.slice(0, 10)}… <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : w.review_note ? (
                        <span className="text-yellow-300/70 italic">{w.review_note}</span>
                      ) : <span className="text-white/20">—</span>}
                    </td>
                    <td className={`p-3 text-right font-mono text-[11px] ${stale ? "text-amber-300" : "text-white/30"}`}>{age}m</td>
                    <td className="p-3 text-right">
                      {w.status === "pending" ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <Button size="sm" disabled={busyId === w.id}
                            onClick={() => approve(w)}
                            className="h-7 px-2.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/30">
                            {busyId === w.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                          </Button>
                          <Button size="sm" disabled={busyId === w.id}
                            onClick={() => { setRejectTarget(w); setRejectReason(""); }}
                            className="h-7 px-2.5 bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-200 border border-yellow-500/30">
                            <X className="h-3 w-3" />
                          </Button>
                        </div>
                      ) : w.status === "processing" ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <Button size="sm" disabled={busyId === w.id} onClick={() => forceComplete(w)}
                            className="h-7 px-2.5 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/30"
                            title="Force complete with tx hash">
                            {busyId === w.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Zap className="h-3 w-3" />}
                          </Button>
                          <Button size="sm" disabled={busyId === w.id} onClick={() => forceFail(w)}
                            className="h-7 px-2.5 bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-200 border border-yellow-500/30"
                            title="Force fail & refund user">
                            <X className="h-3 w-3" />
                          </Button>
                        </div>
                      ) : <span className="text-white/20 text-[10px]">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={!!rejectTarget} onOpenChange={(o) => { if (!o) setRejectTarget(null); }}>
        <DialogContent className="bg-[#0a0a1a] border border-white/10 text-white">
          <DialogHeader><DialogTitle>Reject withdrawal</DialogTitle></DialogHeader>
          {rejectTarget && (
            <div className="space-y-3 text-sm">
              <div className="rounded-lg p-3 bg-white/[0.03] border border-white/10 space-y-1">
                <div className="flex justify-between"><span className="text-white/50">Amount</span><span className="font-mono font-bold">${Number(rejectTarget.amount).toFixed(2)}</span></div>
                <div className="flex justify-between"><span className="text-white/50">Chain</span><span>{rejectTarget.chain}</span></div>
                <div className="flex justify-between"><span className="text-white/50">To</span><span className="font-mono text-[11px]">{rejectTarget.to_address.slice(0, 12)}…{rejectTarget.to_address.slice(-6)}</span></div>
              </div>
              <div>
                <label className="text-xs text-white/60">Reason (refunded to user)</label>
                <Input value={rejectReason} onChange={e => setRejectReason(e.target.value)} maxLength={500}
                  placeholder="e.g. Suspicious address, KYC required…"
                  className="bg-white/[0.03] border-white/10 text-white mt-1" />
              </div>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1 border-white/10 text-white" onClick={() => setRejectTarget(null)}>Cancel</Button>
                <Button onClick={reject} disabled={busyId === rejectTarget.id}
                  className="flex-1 bg-yellow-500 hover:bg-yellow-600 text-white">
                  {busyId === rejectTarget.id ? <Loader2 className="h-4 w-4 animate-spin" /> : "Reject & refund"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
