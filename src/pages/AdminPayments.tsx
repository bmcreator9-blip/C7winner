import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft, RefreshCw, Loader2, Search, CreditCard,
  CheckCircle2, XCircle, Clock, AlertTriangle, RotateCw, Ban, Copy,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { invokeAdmin } from "@/lib/adminApi";

import { toast } from "sonner";

type IntentStatus = "created" | "captured" | "failed" | "cancelled";

interface Intent {
  id: string;
  user_id: string;
  user_email: string | null;
  amount_usd: number;
  paypal_order_id: string | null;
  status: IntentStatus;
  captured_amount: number | null;
  credited: boolean;
  capture_id: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

interface ListResponse {
  ok: boolean;
  counts: Record<IntentStatus, number>;
  intents: Intent[];
}

const STATUS_TONE: Record<IntentStatus, { bg: string; text: string; ring: string; Icon: any; label: string }> = {
  created:   { bg: "bg-amber-500/10",   text: "text-amber-300",   ring: "ring-amber-500/30",   Icon: Clock,           label: "Pending" },
  captured:  { bg: "bg-emerald-500/10", text: "text-emerald-300", ring: "ring-emerald-500/30", Icon: CheckCircle2,    label: "Credited" },
  failed:    { bg: "bg-rose-500/15",    text: "text-rose-300",    ring: "ring-rose-500/40",    Icon: XCircle,         label: "Failed" },
  cancelled: { bg: "bg-white/5",        text: "text-white/50",    ring: "ring-white/10",       Icon: Ban,             label: "Cancelled" },
};

const FILTERS: { key: IntentStatus | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "created", label: "Pending" },
  { key: "captured", label: "Credited" },
  { key: "failed", label: "Failed" },
  { key: "cancelled", label: "Cancelled" },
];

export default function AdminPayments() {
  const [filter, setFilter] = useState<IntentStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actingOn, setActingOn] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<Date | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: res, error: err } = await supabase.functions.invoke<ListResponse>(
        "admin-paypal-intents",
        { body: { action: "list", status: filter, search: search.trim(), limit: 200 } },
      );
      if (err) throw err;
      if (!res?.ok) throw new Error("Bad response");
      setData(res);
      setLastRun(new Date());
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [filter, search]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const reprocess = async (orderId: string) => {
    if (!orderId) return;
    setActingOn(orderId);
    try {
      const { data: res, error: err } = await invokeAdmin<any>("admin-paypal-intents", {
        action: "reprocess", orderId,
      });

      if (err) throw err;
      if (res?.already_credited) {
        toast.success(`Already credited ($${Number(res.credited ?? 0).toFixed(2)})`);
      } else if (res?.ok) {
        toast.success(`Credited $${Number(res.credited ?? 0).toFixed(2)}`);
      } else {
        toast.error(res?.message || res?.error || "Reprocess failed");
      }
      await fetchData();
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    } finally {
      setActingOn(null);
    }
  };

  const markFailed = async (orderId: string) => {
    if (!orderId) return;
    if (!confirm(`Mark ${orderId} as failed? This cannot be undone.`)) return;
    setActingOn(orderId);
    try {
      const { data: res, error: err } = await invokeAdmin<any>("admin-paypal-intents", {
        action: "mark_failed", orderId, reason: "manually closed by admin",
      });

      if (err) throw err;
      if (res?.ok) {
        toast.success("Marked failed");
        await fetchData();
      } else {
        toast.error(res?.error || "Failed");
      }
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    } finally {
      setActingOn(null);
    }
  };

  const counts = data?.counts;
  const totalPending = counts?.created ?? 0;

  const rows = useMemo(() => data?.intents ?? [], [data]);

  return (
    <div className="admin-live-shell min-h-screen text-white">
      <div className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute -top-40 -left-40 h-[600px] w-[600px] rounded-full bg-emerald-500/[0.06] blur-[140px]" />
        <div className="absolute top-1/3 -right-40 h-[500px] w-[500px] rounded-full bg-amber-500/[0.04] blur-[160px]" />
      </div>

      <header className="sticky top-0 z-20 backdrop-blur-xl bg-black/40 border-b border-white/[0.06]">
        <div className="max-w-[1600px] mx-auto px-5 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link to="/admin" className="text-white/40 hover:text-white/80 transition-colors">
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <p className="text-[10px] uppercase tracking-[0.3em] text-emerald-300/70">Payments Console</p>
              <h1 className="text-xl font-bold leading-none flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-emerald-300" /> PayPal Intents
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs">
            {lastRun && <span className="text-white/40">Updated {lastRun.toLocaleTimeString()}</span>}
            <button
              onClick={fetchData}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Refresh
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto px-5 py-6 space-y-6">
        {error && (
          <div className="rounded-lg bg-rose-500/15 border border-rose-500/40 px-4 py-3 text-rose-200 text-sm flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" /> {error}
          </div>
        )}

        {/* Counts */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <SummaryCard label="Pending" value={counts?.created ?? 0} tone="text-amber-300" pulse={totalPending > 0} />
          <SummaryCard label="Credited" value={counts?.captured ?? 0} tone="text-emerald-300" />
          <SummaryCard label="Failed" value={counts?.failed ?? 0} tone="text-rose-300" />
          <SummaryCard label="Cancelled" value={counts?.cancelled ?? 0} tone="text-white/60" />
        </div>

        {/* Filter + search */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={`px-3 py-1.5 rounded-md text-xs border transition-colors ${
                  filter === f.key
                    ? "bg-white/10 border-white/30 text-white"
                    : "bg-white/[0.02] border-white/10 text-white/60 hover:text-white/90"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="ml-auto relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-white/40" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") fetchData(); }}
              placeholder="Search order id, capture id, or user id…"
              className="pl-8 pr-3 py-1.5 rounded-md bg-white/[0.03] border border-white/10 text-sm w-[320px] focus:outline-none focus:border-white/30 placeholder:text-white/30"
            />
          </div>
        </div>

        {/* Table */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-white/[0.03] text-[10px] uppercase tracking-[0.18em] text-white/40">
                <tr>
                  <th className="text-left px-3 py-2.5 font-medium">Status</th>
                  <th className="text-left px-3 py-2.5 font-medium">Order ID</th>
                  <th className="text-left px-3 py-2.5 font-medium">User</th>
                  <th className="text-right px-3 py-2.5 font-medium">Amount</th>
                  <th className="text-left px-3 py-2.5 font-medium">Detail</th>
                  <th className="text-left px-3 py-2.5 font-medium">Updated</th>
                  <th className="text-right px-3 py-2.5 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && !loading && (
                  <tr><td colSpan={7} className="text-center py-12 text-white/40">No intents found</td></tr>
                )}
                {rows.map((it) => {
                  const tone = STATUS_TONE[it.status];
                  const isActing = actingOn === it.paypal_order_id;
                  const canReprocess = !it.credited && (it.status === "created" || it.status === "failed") && !!it.paypal_order_id;
                  const canMarkFailed = !it.credited && it.status === "created" && !!it.paypal_order_id;
                  return (
                    <tr key={it.id} className="border-t border-white/[0.04] hover:bg-white/[0.02]">
                      <td className="px-3 py-2.5">
                        <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] ${tone.bg} ${tone.text} ring-1 ${tone.ring}`}>
                          <tone.Icon className="h-3 w-3" /> {tone.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-white/80">
                        {it.paypal_order_id ? (
                          <button
                            onClick={() => { navigator.clipboard.writeText(it.paypal_order_id!); toast.success("Order ID copied"); }}
                            className="inline-flex items-center gap-1 hover:text-white"
                            title={it.paypal_order_id}
                          >
                            {it.paypal_order_id.slice(0, 12)}…
                            <Copy className="h-2.5 w-2.5 opacity-50" />
                          </button>
                        ) : <span className="text-white/30">—</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="text-[12px] text-white/80 truncate max-w-[200px]">{it.user_email ?? "(no email)"}</div>
                        <div className="text-[10px] font-mono text-white/30 truncate max-w-[200px]">{it.user_id}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        <div className="font-semibold">${Number(it.amount_usd).toFixed(2)}</div>
                        {it.captured_amount != null && it.captured_amount !== it.amount_usd && (
                          <div className="text-[10px] text-emerald-300/80">cap ${Number(it.captured_amount).toFixed(2)}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-white/50 max-w-[260px]">
                        {it.last_error
                          ? <span className="text-rose-300/90 break-words">{it.last_error}</span>
                          : it.capture_id
                            ? <span className="font-mono">cap: {it.capture_id.slice(0, 14)}…</span>
                            : it.credited ? "credited" : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-white/50 whitespace-nowrap">
                        {new Date(it.updated_at).toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {canReprocess && (
                            <button
                              onClick={() => reprocess(it.paypal_order_id!)}
                              disabled={isActing}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 text-[11px] disabled:opacity-50"
                            >
                              {isActing ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCw className="h-3 w-3" />}
                              Reprocess
                            </button>
                          )}
                          {canMarkFailed && (
                            <button
                              onClick={() => markFailed(it.paypal_order_id!)}
                              disabled={isActing}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-200 text-[11px] disabled:opacity-50"
                            >
                              <Ban className="h-3 w-3" /> Mark failed
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {loading && rows.length > 0 && (
            <div className="border-t border-white/[0.04] py-2 text-center text-[11px] text-white/40">
              <Loader2 className="h-3 w-3 animate-spin inline mr-1.5" /> Refreshing…
            </div>
          )}
        </div>

        <UpiDepositsSection />
        <UnmatchedSection />
      </main>
    </div>
  );
}

interface Unmatched {
  id: string;
  paypal_capture_id: string;
  paypal_order_id: string | null;
  payer_email: string | null;
  amount_usd: number;
  status: "unmatched" | "assigned" | "ignored";
  created_at: string;
}

function UnmatchedSection() {
  const [rows, setRows] = useState<Unmatched[]>([]);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<string | null>(null);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("paypal_unmatched_payments")
      .select("id,paypal_capture_id,paypal_order_id,payer_email,amount_usd,status,created_at")
      .eq("status", "unmatched")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) toast.error(error.message);
    setRows((data ?? []) as Unmatched[]);
    setLoading(false);
  }, []);

  useEffect(() => { fetchRows(); }, [fetchRows]);

  const assign = async (row: Unmatched) => {
    const input = prompt(
      `Assign $${row.amount_usd.toFixed(2)} from ${row.payer_email ?? "unknown payer"} to which user?\n\nPaste user email OR user UUID:`
    );
    if (!input) return;
    const trimmed = input.trim();
    setActing(row.id);
    try {
      let userId = trimmed;
      if (trimmed.includes("@")) {
        const { data: prof, error: pErr } = await supabase
          .from("profiles").select("id").eq("email", trimmed.toLowerCase()).maybeSingle();
        if (pErr) throw pErr;
        if (!prof) throw new Error("No profile found with that email");
        userId = prof.id;
      }
      const { error } = await supabase.rpc("resolve_unmatched_paypal_payment", {
        p_unmatched_id: row.id,
        p_target_user_id: userId,
      });
      if (error) throw error;
      toast.success(`Credited $${row.amount_usd.toFixed(2)}`);
      await fetchRows();
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    } finally {
      setActing(null);
    }
  };

  return (
    <section className="rounded-xl border border-amber-500/20 bg-amber-500/[0.03] overflow-hidden">
      <div className="px-4 py-3 border-b border-amber-500/20 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-amber-200 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" /> Unmatched PayPal payments
          </h2>
          <p className="text-[11px] text-white/50 mt-0.5">
            Webhook captures whose PayPal payer email did not match any account. Assign manually.
          </p>
        </div>
        <button
          onClick={fetchRows}
          disabled={loading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 text-xs disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Refresh
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-white/[0.02] text-[10px] uppercase tracking-[0.18em] text-white/40">
            <tr>
              <th className="text-left px-3 py-2 font-medium">Capture</th>
              <th className="text-left px-3 py-2 font-medium">Payer email</th>
              <th className="text-right px-3 py-2 font-medium">Amount</th>
              <th className="text-left px-3 py-2 font-medium">Received</th>
              <th className="text-right px-3 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !loading && (
              <tr><td colSpan={5} className="text-center py-6 text-white/40 text-xs">No unmatched payments — webhook is clean.</td></tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-white/[0.04]">
                <td className="px-3 py-2 font-mono text-[11px] text-white/70">{r.paypal_capture_id.slice(0, 16)}…</td>
                <td className="px-3 py-2 text-[12px] text-white/80">{r.payer_email ?? <span className="text-white/30">unknown</span>}</td>
                <td className="px-3 py-2 text-right tabular-nums font-semibold">${Number(r.amount_usd).toFixed(2)}</td>
                <td className="px-3 py-2 text-[11px] text-white/50 whitespace-nowrap">{new Date(r.created_at).toLocaleString()}</td>
                <td className="px-3 py-2 text-right">
                  <button
                    onClick={() => assign(r)}
                    disabled={acting === r.id}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 text-[11px] disabled:opacity-50"
                  >
                    {acting === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
                    Assign & credit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function SummaryCard({ label, value, tone, pulse }: { label: string; value: number; tone: string; pulse?: boolean }) {
  return (
    <div className={`rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 ${pulse ? "animate-pulse" : ""}`}>
      <div className="text-[10px] uppercase tracking-[0.2em] text-white/40">{label}</div>
      <div className={`text-3xl font-bold mt-1 ${tone}`}>{value}</div>
    </div>
  );
}

// ============================================================
// UPI Deposits — manual review/credit queue
// ============================================================
interface UpiRow {
  id: string;
  user_id: string;
  user_upi_id: string;
  amount_inr: number;
  amount_usdt: number | null;
  utr_reference: string;
  status: "pending" | "credited" | "rejected";
  review_note: string | null;
  created_at: string;
  reviewed_at: string | null;
}

function UpiDepositsSection() {
  const [rows, setRows] = useState<UpiRow[]>([]);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<string | null>(null);
  const [platformUpi, setPlatformUpi] = useState("");

  const fetchRows = useCallback(async () => {
    setLoading(true);
    let q = supabase
      .from("upi_deposits" as any)
      .select("id,user_id,user_upi_id,amount_inr,amount_usdt,utr_reference,status,review_note,created_at,reviewed_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (filter === "pending") q = q.eq("status", "pending");
    const { data, error } = await q;
    if (error) toast.error(error.message);
    const list = ((data as any[]) ?? []) as UpiRow[];
    setRows(list);

    // Resolve emails for visible users
    const ids = Array.from(new Set(list.map((r) => r.user_id)));
    if (ids.length) {
      const { data: profs } = await supabase
        .from("profiles").select("id,email").in("id", ids);
      const map: Record<string, string> = {};
      (profs ?? []).forEach((p: any) => { map[p.id] = p.email || ""; });
      setEmails(map);
    }
    setLoading(false);
  }, [filter]);

  useEffect(() => { fetchRows(); }, [fetchRows]);
  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("admin_casino_config")
        .select("platform_upi_id").eq("id", "default").maybeSingle();
      setPlatformUpi((data as any)?.platform_upi_id || "");
    })();
  }, []);

  const savePlatformUpi = async () => {
    const val = prompt("Set platform UPI ID (shown to users on deposit page):", platformUpi || "");
    if (val === null) return;
    const { error } = await supabase
      .from("admin_casino_config")
      .update({ platform_upi_id: val.trim() } as any)
      .eq("id", "default");
    if (error) { toast.error(error.message); return; }
    setPlatformUpi(val.trim());
    toast.success("Platform UPI updated");
  };

  const approve = async (r: UpiRow) => {
    const input = prompt(
      `Approve ₹${r.amount_inr} from ${emails[r.user_id] || r.user_id}?\n\nUSDT amount to credit (leave blank for auto ≈ ₹83 / $1):`
    );
    if (input === null) return;
    const usdt = input.trim() === "" ? null : Number(input);
    if (input.trim() !== "" && (!isFinite(usdt!) || usdt! <= 0)) {
      toast.error("Invalid amount"); return;
    }
    setActing(r.id);
    try {
      const { data, error } = await supabase.functions.invoke("admin-credit-upi", {
        body: { deposit_id: r.id, action: "approve", usdt_amount: usdt, note: null },
        headers: sessionStorage.getItem("dtx_admin_auth")
          ? { "x-admin-pin-session": sessionStorage.getItem("dtx_admin_auth") as string }
          : undefined,
      });

      if (error) throw error;
      const res = data as any;
      if (!res?.success) throw new Error(res?.message || res?.error || "Failed");
      toast.success(`Credited $${Number(res.amount_usdt).toFixed(2)} USDT · email + referral fired`);
      await fetchRows();
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    } finally {
      setActing(null);
    }
  };

  const reject = async (r: UpiRow) => {
    const note = prompt(`Reject UTR ${r.utr_reference}? Optional reason:`, "UTR not found");
    if (note === null) return;
    setActing(r.id);
    try {
      const { data, error } = await supabase.functions.invoke("admin-credit-upi", {
        body: { deposit_id: r.id, action: "reject", usdt_amount: null, note },
        headers: sessionStorage.getItem("dtx_admin_auth")
          ? { "x-admin-pin-session": sessionStorage.getItem("dtx_admin_auth") as string }
          : undefined,
      });

      if (error) throw error;
      const res = data as any;
      if (!res?.success) throw new Error(res?.message || res?.error || "Failed");
      toast.success("Rejected");
      await fetchRows();
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    } finally {
      setActing(null);
    }
  };

  const pendingCount = rows.filter((r) => r.status === "pending").length;

  return (
    <section className="rounded-xl border border-cyan-500/20 bg-cyan-500/[0.03] overflow-hidden">
      <div className="px-4 py-3 border-b border-cyan-500/20 flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-sm font-semibold text-cyan-200 flex items-center gap-2">
            <CreditCard className="h-4 w-4" /> UPI deposits {pendingCount > 0 && (
              <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px]">{pendingCount} pending</span>
            )}
          </h2>
          <p className="text-[11px] text-white/50 mt-0.5">
            Verify UTR against your bank app, then approve to credit the user's wallet.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="text-[11px] text-white/60 font-mono">
            UPI: <span className={platformUpi ? "text-cyan-200" : "text-amber-300"}>{platformUpi || "(not set)"}</span>
          </div>
          <button onClick={savePlatformUpi}
            className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[11px]">
            Edit
          </button>
          <div className="flex gap-1.5">
            {(["pending","all"] as const).map((k) => (
              <button key={k} onClick={() => setFilter(k)}
                className={`px-2.5 py-1 rounded-md text-[11px] border ${
                  filter === k
                    ? "bg-white/10 border-white/30 text-white"
                    : "bg-white/[0.02] border-white/10 text-white/60"
                }`}>{k === "pending" ? "Pending" : "All"}</button>
            ))}
          </div>
          <button onClick={fetchRows} disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-200 text-xs disabled:opacity-50">
            {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Refresh
          </button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-white/[0.02] text-[10px] uppercase tracking-[0.18em] text-white/40">
            <tr>
              <th className="text-left px-3 py-2 font-medium">Status</th>
              <th className="text-left px-3 py-2 font-medium">User</th>
              <th className="text-right px-3 py-2 font-medium">₹ INR</th>
              <th className="text-left px-3 py-2 font-medium">User UPI</th>
              <th className="text-left px-3 py-2 font-medium">UTR</th>
              <th className="text-left px-3 py-2 font-medium">Submitted</th>
              <th className="text-right px-3 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !loading && (
              <tr><td colSpan={7} className="text-center py-6 text-white/40 text-xs">No UPI submissions.</td></tr>
            )}
            {rows.map((r) => {
              const tone =
                r.status === "credited" ? "text-emerald-300 bg-emerald-500/10 ring-emerald-500/30" :
                r.status === "rejected" ? "text-rose-300 bg-rose-500/10 ring-rose-500/30" :
                "text-amber-300 bg-amber-500/10 ring-amber-500/30";
              return (
                <tr key={r.id} className="border-t border-white/[0.04]">
                  <td className="px-3 py-2">
                    <span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] ring-1 ${tone}`}>{r.status}</span>
                  </td>
                  <td className="px-3 py-2">
                    <div className="text-[12px] text-white/80 truncate max-w-[200px]">{emails[r.user_id] || "—"}</div>
                    <div className="text-[10px] font-mono text-white/30 truncate max-w-[200px]">{r.user_id}</div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">
                    ₹{Number(r.amount_inr).toFixed(0)}
                    {r.amount_usdt != null && (
                      <div className="text-[10px] text-emerald-300/80">${Number(r.amount_usdt).toFixed(2)}</div>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px] text-white/70">{r.user_upi_id}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-white/80">
                    <button onClick={() => { navigator.clipboard.writeText(r.utr_reference); toast.success("UTR copied"); }}
                      className="inline-flex items-center gap-1 hover:text-white">
                      {r.utr_reference} <Copy className="h-2.5 w-2.5 opacity-50" />
                    </button>
                  </td>
                  <td className="px-3 py-2 text-[11px] text-white/50 whitespace-nowrap">
                    {new Date(r.created_at).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {r.status === "pending" ? (
                      <div className="flex items-center justify-end gap-1.5">
                        <button onClick={() => approve(r)} disabled={acting === r.id}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 text-[11px] disabled:opacity-50">
                          {acting === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />} Approve
                        </button>
                        <button onClick={() => reject(r)} disabled={acting === r.id}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-200 text-[11px] disabled:opacity-50">
                          <XCircle className="h-3 w-3" /> Reject
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] text-white/40">{r.review_note || "—"}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
