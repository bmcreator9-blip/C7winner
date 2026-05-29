import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft, Bitcoin, Building2, Loader2, Smartphone, Wallet,
  Mail, ShieldCheck, RefreshCw, Copy, AlertTriangle, Clock, CheckCircle2, XCircle, Ban,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import DtxButton from "@/components/ui/DtxButton";

type Method = "crypto" | "paypal" | "upi" | "bank";

interface RecentRow {
  id: string;
  method: string;
  detail: string | null;
  amount_usd: number;
  fee: number | null;
  net_usd: number | null;
  status: string;
  tx_reference: string | null;
  created_at: string;
}
interface Summary {
  balance: number;
  daily_used: number;
  daily_cap: number;
  remaining: number;
  recent: RecentRow[];
}

const METHODS: { key: Method; label: string; icon: any }[] = [
  { key: "crypto", label: "Crypto", icon: Bitcoin },
  { key: "paypal", label: "PayPal", icon: Wallet },
  { key: "upi",    label: "UPI",    icon: Smartphone },
  { key: "bank",   label: "Bank",   icon: Building2 },
];

const STATUS_TONE: Record<string, { bg: string; text: string; ring: string; label: string; Icon: any; hint: string }> = {
  pending:    { bg: "bg-amber-500/15",   text: "text-amber-200",   ring: "ring-amber-500/30",   label: "Pending",    Icon: Clock,         hint: "Queued for admin review. You can still cancel." },
  processing: { bg: "bg-sky-500/15",     text: "text-sky-200",     ring: "ring-sky-500/30",     label: "Processing", Icon: Loader2,       hint: "Approved — payout is being sent to your destination." },
  approved:   { bg: "bg-sky-500/15",     text: "text-sky-200",     ring: "ring-sky-500/30",     label: "Processing", Icon: Loader2,       hint: "Approved — payout is being sent to your destination." },
  completed:  { bg: "bg-emerald-500/15", text: "text-emerald-200", ring: "ring-emerald-500/30", label: "Completed",  Icon: CheckCircle2,  hint: "Funds have been sent. Check your destination account." },
  rejected:   { bg: "bg-rose-500/15",    text: "text-rose-200",    ring: "ring-rose-500/30",    label: "Rejected",   Icon: XCircle,       hint: "Declined by admin. Funds returned to your wallet." },
  cancelled:  { bg: "bg-white/5",        text: "text-white/50",    ring: "ring-white/10",       label: "Cancelled",  Icon: Ban,           hint: "You cancelled this request. Funds returned to your wallet." },
};

const STEPS = ["pending", "processing", "completed"] as const;
function statusStage(status: string): number {
  if (status === "completed") return 2;
  if (status === "processing" || status === "approved") return 1;
  return 0; // pending / rejected / cancelled all start at 0
}

// Map backend errors to friendly text. Accepts edge-fn JSON error, RPC error, or raw string.
function friendlyError(input: unknown, fallback = "Something went wrong. Please try again."): string {
  const raw = (typeof input === "string" ? input : (input as any)?.message || (input as any)?.error || "").toString();
  const s = raw.toLowerCase();
  if (!s) return fallback;
  if (s.includes("insufficient") || s.includes("balance")) return "Your balance is too low for this withdrawal.";
  if (s.includes("min") && s.includes("amount")) return "Amount is below the minimum for this method.";
  if (s.includes("max") && s.includes("amount")) return "Amount is above the maximum for this method.";
  if (s.includes("daily") && (s.includes("cap") || s.includes("limit"))) return "You've hit today's $5,000 withdrawal cap. Try again after midnight UTC.";
  if (s.includes("wagered") || s.includes("wager")) return "You need to wager your deposit at least once before withdrawing.";
  if (s.includes("hold") || s.includes("24") || s.includes("new account")) return "New accounts have a 24-hour withdrawal hold. Please try again later.";
  if (s.includes("otp") && (s.includes("invalid") || s.includes("incorrect") || s.includes("wrong"))) return "That email code is invalid. Request a new one and try again.";
  if (s.includes("otp") && s.includes("expired")) return "Your email code has expired. Please request a new one.";
  if (s.includes("otp") && s.includes("rate")) return "Too many code requests. Please wait a minute and try again.";
  if (s.includes("pin") && (s.includes("invalid") || s.includes("incorrect") || s.includes("wrong"))) return "Security PIN is incorrect.";
  if (s.includes("pin") && s.includes("locked")) return "Security PIN is locked after too many attempts. Try again later.";
  if (s.includes("rate") || s.includes("too many")) return "Too many attempts. Please wait a moment and try again.";
  if (s.includes("address") && s.includes("invalid")) return "That wallet address looks invalid for the selected network.";
  if (s.includes("network") || s.includes("fetch")) return "Network issue — check your connection and try again.";
  if (s.includes("unauthor") || s.includes("jwt") || s.includes("not authenticated")) return "Your session expired. Please sign in again.";
  if (s.includes("flagged")) return "This amount needs admin review. We'll process it shortly.";
  if (s.includes("duplicate") || s.includes("already")) return "A similar request was just submitted. Check your recent withdrawals.";
  return raw.length < 140 ? raw : fallback;
}

export default function DtxWithdrawPage() {
  const [tab, setTab] = useState<Method>("crypto");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [userEmail, setUserEmail] = useState<string>("");
  const [twoFa, setTwoFa] = useState(false);

  const [withdrawable, setWithdrawable] = useState<number | null>(null);
  const [capInfo, setCapInfo] = useState<{ total_deposited: number; realized_profit: number; quarantine: boolean } | null>(null);

  const fetchSummary = useCallback(async () => {
    setLoading(true);
    const { data: u } = await supabase.auth.getUser();
    const [{ data, error }, capRes] = await Promise.all([
      supabase.rpc("get_user_withdrawal_summary"),
      u?.user?.id ? supabase.rpc("rpc_compute_withdrawable", { p_user_id: u.user.id }) : Promise.resolve({ data: null, error: null } as any),
    ]);
    if (error) toast.error(friendlyError(error, "Could not load withdrawal info."));
    else setSummary(data as unknown as Summary);
    if (!capRes.error && capRes.data) {
      const c = capRes.data as any;
      setWithdrawable(Number(c.withdrawable ?? 0));
      setCapInfo({
        total_deposited: Number(c.total_deposited ?? 0),
        realized_profit: Number(c.realized_profit ?? 0),
        quarantine: !!c.quarantine,
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getUser();
      setUserEmail((data?.user?.email ?? "").toLowerCase());
      if (data?.user?.id) {
        const { data: prof } = await supabase.from("profiles")
          .select("two_factor_enabled").eq("id", data.user.id).maybeSingle();
        setTwoFa(!!prof?.two_factor_enabled);
      }
      fetchSummary();
    })();
  }, [fetchSummary]);

  // Realtime: refresh on changes to either withdrawal table for this user
  useEffect(() => {
    const ch = supabase.channel("user-withdrawals")
      .on("postgres_changes", { event: "*", schema: "public", table: "payout_requests" }, () => fetchSummary())
      .on("postgres_changes", { event: "*", schema: "public", table: "crypto_withdrawals" }, () => fetchSummary())
      .on("postgres_changes", { event: "*", schema: "public", table: "casino_wallets" }, () => fetchSummary())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [fetchSummary]);

  const balance = summary?.balance ?? 0;
  const remaining = withdrawable !== null
    ? Math.min(summary?.remaining ?? 5000, withdrawable)
    : (summary?.remaining ?? 5000);

  return (
    <div className="min-h-screen bg-dtx-bg text-dtx-text">
      <header className="sticky top-0 z-20 bg-dtx-bg/85 backdrop-blur border-b border-dtx-border/60">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
          <Link to="/dtx" className="p-2 -ml-2 hover:bg-white/5 rounded-md">
            <ArrowLeft className="h-4 w-4 text-dtx-muted" />
          </Link>
          <div className="flex-1">
            <h1 className="font-display text-lg font-bold leading-none">Withdraw Funds</h1>
            <p className="text-[11px] text-dtx-muted mt-0.5">
              <span className="font-mono tabular-nums text-dtx-gold">${balance.toFixed(2)}</span> USDT available
              <span className="mx-2 text-white/20">·</span>
              <span className="text-emerald-300/80">${remaining.toFixed(0)}</span> remaining today
            </p>
          </div>
          <DtxButton
            variant="ghost"
            size="sm"
            onClick={fetchSummary}
            disabled={loading}
            aria-label="Refresh"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4 text-dtx-muted" />}
          </DtxButton>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-5 space-y-5">
        {/* Tabs */}
        <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-white/[0.03] border border-dtx-border/60">
          {METHODS.map((m) => {
            const active = tab === m.key;
            const Icon = m.icon;
            return (
              <button
                key={m.key}
                onClick={() => setTab(m.key)}
                className={`flex flex-col items-center gap-1 py-2.5 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? "bg-dtx-gold/15 text-dtx-gold ring-1 ring-dtx-gold/40"
                    : "text-dtx-muted hover:text-dtx-text hover:bg-white/5"
                }`}
              >
                <Icon className="h-4 w-4" />
                {m.label}
              </button>
            );
          })}
        </div>

        {/* Withdrawable cap banner */}
        {capInfo && (capInfo.quarantine || capInfo.total_deposited <= 0 || (withdrawable ?? 0) < balance) && (
          <div className={`rounded-xl border p-3 text-[12px] ${capInfo.quarantine ? "border-rose-500/40 bg-rose-500/10 text-rose-200" : "border-amber-400/40 bg-amber-400/10 text-amber-100"}`}>
            {capInfo.quarantine ? (
              <>🚫 <b>Wallet under review.</b> Withdrawals are paused while our team reconciles your account. Contact support.</>
            ) : capInfo.total_deposited <= 0 ? (
              <>🔒 <b>Deposit required.</b> You must make at least one verified deposit before any withdrawal can be processed.</>
            ) : (
              <>ℹ️ Withdrawable now: <b className="font-mono">${(withdrawable ?? 0).toFixed(2)}</b> of ${balance.toFixed(2)} balance. Remaining funds are still wagering through bonus/promotion credits.</>
            )}
          </div>
        )}


        {/* Form */}
        <div className="rounded-2xl border border-dtx-border/60 bg-white/[0.02] p-4 sm:p-5">
          {tab === "crypto" && <CryptoForm balance={balance} remaining={remaining} onDone={fetchSummary} />}
          {tab === "paypal" && <FiatForm method="paypal" balance={balance} remaining={remaining} userEmail={userEmail} twoFa={twoFa} onDone={fetchSummary} />}
          {tab === "upi"    && <FiatForm method="upi"    balance={balance} remaining={remaining} userEmail={userEmail} twoFa={twoFa} onDone={fetchSummary} />}
          {tab === "bank"   && <FiatForm method="bank"   balance={balance} remaining={remaining} userEmail={userEmail} twoFa={twoFa} onDone={fetchSummary} />}
        </div>

        {/* Rules */}
        <div className="rounded-xl border border-dtx-border/60 bg-white/[0.02] p-4 text-[12px] text-dtx-muted space-y-1.5">
          <h3 className="text-dtx-text font-semibold text-sm flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-300" /> Withdrawal rules
          </h3>
          <ul className="list-disc list-inside space-y-1">
            <li>Minimum: <span className="text-white/80">$10 (crypto/UPI)</span>, $20 (PayPal), $50 (bank)</li>
            <li>Daily cap: <span className="text-white/80">$5,000</span> across all methods</li>
            <li>Processing time: <span className="text-white/80">1–24 hours</span> after admin review</li>
            <li>Amounts above $1,000 are flagged for manual review</li>
            <li>New accounts (under 24 h old) are held until the window passes</li>
            <li>Email OTP is required on every withdrawal{twoFa ? "; security PIN also required" : ""}</li>
          </ul>
        </div>

        {/* Recent */}
        <div className="rounded-xl border border-dtx-border/60 bg-white/[0.02] overflow-hidden">
          <div className="px-4 py-3 border-b border-dtx-border/60 text-sm font-semibold flex items-center justify-between">
            <span>Recent withdrawals</span>
            <span className="text-[11px] text-dtx-muted">last 20</span>
          </div>
          {summary?.recent?.length ? (
            <ul className="divide-y divide-white/[0.04]">
              {summary.recent.map((r) => {
                const tone = STATUS_TONE[r.status] ?? STATUS_TONE.pending;
                const Icon = tone.Icon;
                const canCancel = r.method !== "crypto" && r.status === "pending";
                return (
                  <li key={r.id} className="px-4 py-3 space-y-2">
                    <div className="flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 text-[12px] uppercase tracking-wider text-dtx-muted">
                          <span>{r.method}</span>
                          {r.detail && <span className="font-mono text-white/60 truncate">· {r.detail}</span>}
                        </div>
                        <div className="text-sm font-mono tabular-nums mt-0.5">
                          ${Number(r.amount_usd).toFixed(2)}
                          {r.net_usd != null && r.net_usd !== r.amount_usd && (
                            <span className="text-dtx-muted text-[11px] ml-1">
                              (net ${Number(r.net_usd).toFixed(2)})
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-dtx-muted mt-0.5">
                          {new Date(r.created_at).toLocaleString()}
                          {r.tx_reference && (
                            <button
                              onClick={() => { navigator.clipboard.writeText(r.tx_reference!); toast.success("Reference copied"); }}
                              className="ml-2 inline-flex items-center gap-0.5 hover:text-white/80"
                              title={r.tx_reference}
                            >
                              <span className="font-mono">{r.tx_reference.slice(0, 14)}…</span>
                              <Copy className="h-2.5 w-2.5 opacity-60" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] ${tone.bg} ${tone.text} ring-1 ${tone.ring}`}>
                          <Icon className={`h-3 w-3 ${r.status === "processing" || r.status === "approved" ? "animate-spin" : ""}`} />
                          {tone.label}
                        </span>
                        {canCancel && <CancelButton id={r.id} onDone={() => fetchSummary()} />}
                      </div>
                    </div>
                    <StatusStepper status={r.status} />
                    <p className="text-[11px] text-dtx-muted leading-snug">{tone.hint}</p>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="px-4 py-8 text-center text-dtx-muted text-sm">No withdrawals yet.</div>
          )}
        </div>
      </main>
    </div>
  );
}

function StatusStepper({ status }: { status: string }) {
  const isRejected = status === "rejected";
  const isCancelled = status === "cancelled";
  const stage = statusStage(status);
  const labels = isRejected
    ? ["Pending", "Review", "Rejected"]
    : isCancelled
    ? ["Pending", "Cancelled", "—"]
    : ["Pending", "Processing", "Completed"];
  const activeColor = isRejected ? "bg-rose-400" : isCancelled ? "bg-white/30" : "bg-emerald-400";
  const finalIdx = isRejected || isCancelled ? (isCancelled ? 1 : 2) : stage;
  return (
    <div className="flex items-center gap-1.5 pt-0.5" aria-label={`status: ${status}`}>
      {labels.map((lbl, i) => {
        const reached = i <= finalIdx;
        return (
          <div key={lbl} className="flex items-center gap-1.5 flex-1">
            <div className={`h-1.5 flex-1 rounded-full ${reached ? activeColor : "bg-white/10"}`} />
            <span className={`text-[9px] uppercase tracking-wider ${reached ? "text-white/70" : "text-white/30"}`}>
              {lbl}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function CancelButton({ id, onDone }: { id: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <DtxButton
      variant="danger"
      size="sm"
      loading={busy}
      disabled={busy}
      onClick={async () => {
        if (!confirm("Cancel this withdrawal? Funds will be returned to your wallet.")) return;
        setBusy(true);
        const { error } = await supabase.rpc("cancel_payout_request", { p_id: id });
        setBusy(false);
        if (error) toast.error(friendlyError(error, "Could not cancel — please retry."));
        else { toast.success("Cancelled — funds returned"); onDone(); }
      }}
    >
      Cancel
    </DtxButton>
  );
}

// ============== Crypto form (uses casino-withdraw edge fn directly) ==============
function CryptoForm({ balance, remaining, onDone }: { balance: number; remaining: number; onDone: () => void }) {
  const [address, setAddress] = useState("");
  const [amount, setAmount] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [chain, setChain] = useState<"TRC20">("TRC20");

  const fee = +(1 + ((Number(amount) || 0) * 0.005)).toFixed(2);
  const amt = Number(amount) || 0;
  const net = Math.max(0, +(amt - fee).toFixed(2));
  const max = Math.min(balance, remaining);

  const submittingRef = useRef(false);
  const submit = async () => {
    if (submittingRef.current || busy) return; // debounce duplicate submits
    if (amt < 10) return toast.error("Minimum withdrawal is $10");
    if (amt > balance) return toast.error("Insufficient balance");
    if (amt > remaining) return toast.error(`Daily cap exceeded (remaining $${remaining.toFixed(0)})`);
    if (!address.trim()) return toast.error("Wallet address required");
    const addr = address.trim();
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr)) {
      return toast.error("Invalid TRC20 address — must be 34 characters starting with T");
    }

    submittingRef.current = true;
    setBusy(true);
    try {
      // Balance desync guard — re-read live summary before submitting.
      const { data: fresh } = await supabase.rpc("get_user_withdrawal_summary");
      const liveBalance = Number((fresh as any)?.balance ?? balance);
      if (amt > liveBalance) {
        toast.error(`Balance changed — available $${liveBalance.toFixed(2)}`);
        return;
      }

      const idemKey = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);
      const { data, error } = await supabase.functions.invoke("casino-withdraw", {
        body: { chain, to_address: address.trim(), amount: amt, idempotency_key: idemKey },
        headers: { "Idempotency-Key": idemKey },
      });
      if (error || (data as any)?.error) {
        toast.error(friendlyError((data as any)?.error || error, "Withdrawal failed. Please try again."));
        return;
      }
      toast.success("Withdrawal submitted — pending admin review");
      setAmount(""); setAddress("");
      onDone();
    } finally {
      setBusy(false);
      // small cooldown so a stray double-tap can't re-fire
      setTimeout(() => { submittingRef.current = false; }, 1500);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Select label="Coin" value="USDT" onChange={() => {}} options={["USDT"]} />
        <Select label="Network" value={chain} onChange={() => {}} options={["TRC20"]} />
        {/* ERC20 disabled — backend supports TRC20 USDT only */}
      </div>
      <Input label="Wallet address" value={address} onChange={setAddress} placeholder={`Your ${chain} address`} mono />
      <AmountInput value={amount} onChange={setAmount} balance={balance} remaining={remaining} max={max} />
      <FeeBlock fee={fee} net={net} processing="Network confirms in 5–30 min" />
      <DtxButton
        variant="primary"
        size="lg"
        fullWidth
        onClick={submit}
        loading={busy}
        disabled={busy || amt < 10 || amt > balance || !address.trim()}
      >
        Withdraw
      </DtxButton>
    </div>
  );
}

// ============== Fiat form (PayPal / UPI / Bank) ==============
function FiatForm(props: {
  method: "paypal" | "upi" | "bank";
  balance: number; remaining: number;
  userEmail: string; twoFa: boolean;
  onDone: () => void;
}) {
  const { method, balance, remaining, userEmail, twoFa, onDone } = props;
  const [amount, setAmount] = useState("");
  const [paypalEmail, setPaypalEmail] = useState("");
  const [upiId, setUpiId] = useState("");
  const [bank, setBank] = useState({ account_holder: "", account_number: "", ifsc: "" });
  const [otp, setOtp] = useState("");
  const [pin, setPin] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const cfg = useMemo(() => {
    if (method === "paypal") return { min: 20, fee: 0.25, processing: "1–24 hours" };
    if (method === "upi")    return { min: 10, fee: 0,    processing: "Instant" };
    return                          { min: 50, fee: 2,    processing: "1–3 business days" };
  }, [method]);

  const amt = Number(amount) || 0;
  const net = Math.max(0, +(amt - cfg.fee).toFixed(2));
  const max = Math.min(balance, remaining);
  const inrEquivalent = (amt * 83.5).toFixed(0); // rough display only
  const destinationValid =
    method === "paypal" ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(paypalEmail.trim())
    : method === "upi"  ? /^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(upiId.trim())
    : !!bank.account_holder.trim() && !!bank.account_number.trim() && !!bank.ifsc.trim();
  const canSubmit = amt >= cfg.min && amt <= balance && amt <= remaining && destinationValid && /^\d{6}$/.test(otp) && (!twoFa || pin.length >= 4);

  const sendOtp = async () => {
    if (!userEmail) return toast.error("No email on file");
    setSendingOtp(true);
    const { error } = await supabase.functions.invoke("send-otp-email", { body: { email: userEmail } });
    setSendingOtp(false);
    if (error) { toast.error(friendlyError(error, "Could not send code. Try again.")); return; }
    setOtpSent(true);
    toast.success(`Code sent to ${userEmail}`);
  };

  const submit = async () => {
    if (inFlight.current || busy) return;
    inFlight.current = true; setBusy(true);
    try {
      // Balance desync guard
      const { data: fresh } = await supabase.rpc("get_user_withdrawal_summary");
      const liveBalance = Number((fresh as any)?.balance ?? balance);
      if (amt > liveBalance) {
        toast.error(`Balance changed — available $${liveBalance.toFixed(2)}`);
        return;
      }
      const destination =
        method === "paypal" ? { email: paypalEmail.trim() }
        : method === "upi"  ? { upi_id: upiId.trim() }
        :                     { account_holder: bank.account_holder.trim(),
                                account_number: bank.account_number.trim(),
                                ifsc: bank.ifsc.trim() };
      const { data, error } = await supabase.functions.invoke("submit-payout-request", {
        body: { method, amount: amt, destination, otp_code: otp, pin: twoFa ? pin : null },
      });
      if (error || (data as any)?.error) {
        toast.error(friendlyError((data as any)?.error || error, "Withdrawal failed. Please try again."));
        return;
      }
      const flag = (data as any)?.flagged_reason;
      toast.success(flag ? `Submitted — held for review (${flag})` : "Withdrawal submitted — pending");
      setAmount(""); setOtp(""); setPin(""); setOtpSent(false);
      setPaypalEmail(""); setUpiId(""); setBank({ account_holder: "", account_number: "", ifsc: "" });
      onDone();
    } finally {
      setBusy(false);
      setTimeout(() => { inFlight.current = false; }, 1500);
    }
  };

  return (
    <div className="space-y-3">
      {method === "paypal" && (
        <Input label="PayPal email" value={paypalEmail} onChange={setPaypalEmail} placeholder="you@paypal.com" type="email" />
      )}
      {method === "upi" && (
        <Input label="UPI ID" value={upiId} onChange={setUpiId} placeholder="yourname@bank" />
      )}
      {method === "bank" && (
        <div className="space-y-2">
          <Input label="Account holder" value={bank.account_holder} onChange={(v) => setBank({ ...bank, account_holder: v })} placeholder="Full name" />
          <div className="grid grid-cols-2 gap-2">
            <Input label="Account number" value={bank.account_number} onChange={(v) => setBank({ ...bank, account_number: v })} mono />
            <Input label="IFSC / SWIFT" value={bank.ifsc} onChange={(v) => setBank({ ...bank, ifsc: v.toUpperCase() })} mono />
          </div>
        </div>
      )}

      <AmountInput value={amount} onChange={setAmount} balance={balance} remaining={remaining} max={max} min={cfg.min} />
      {method === "upi" && amt > 0 && (
        <div className="text-[11px] text-dtx-muted -mt-1">≈ ₹{inrEquivalent} INR</div>
      )}

      <FeeBlock fee={cfg.fee} net={net} processing={cfg.processing} />

      {/* OTP */}
      <div className="rounded-lg border border-dtx-border/60 bg-white/[0.02] p-3 space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-[12px] text-dtx-text font-semibold flex items-center gap-1.5">
            <Mail className="h-3.5 w-3.5" /> Email verification
          </div>
          <DtxButton
            variant="secondary"
            size="sm"
            onClick={sendOtp}
            loading={sendingOtp}
            disabled={sendingOtp || !userEmail}
          >
            {otpSent ? "Resend code" : "Send code"}
          </DtxButton>
        </div>
        <input
          value={otp}
          onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
          placeholder="6-digit code"
          inputMode="numeric"
          className="w-full bg-dtx-bg/60 border border-dtx-border/60 rounded-md px-3 py-2 font-mono tabular-nums tracking-[0.4em] text-center text-sm focus:outline-none focus:border-dtx-gold/60"
        />
        {!otpSent && <p className="text-[10px] text-dtx-muted">Sent to {userEmail || "your account email"}</p>}
      </div>

      {twoFa && (
        <div className="rounded-lg border border-dtx-border/60 bg-white/[0.02] p-3 space-y-2">
          <div className="text-[12px] text-dtx-text font-semibold flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" /> Security PIN
          </div>
          <input
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
            placeholder="Your 2FA PIN"
            type="password"
            inputMode="numeric"
            className="w-full bg-dtx-bg/60 border border-dtx-border/60 rounded-md px-3 py-2 font-mono tabular-nums tracking-[0.4em] text-center text-sm focus:outline-none focus:border-dtx-gold/60"
          />
        </div>
      )}

      <DtxButton
        variant="primary"
        size="lg"
        fullWidth
        onClick={submit}
        loading={busy}
        disabled={!canSubmit || busy}
      >
        Withdraw
      </DtxButton>

      {amt > 1000 && (
        <div className="flex items-center gap-2 text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2">
          <AlertTriangle className="h-3.5 w-3.5" />
          Amounts over $1,000 are flagged for manual admin review.
        </div>
      )}
    </div>
  );
}

// ============== Tiny shared UI ==============
function Input({ label, value, onChange, placeholder, type = "text", mono = false }: any) {
  return (
    <label className="block">
      <span className="text-[11px] uppercase tracking-wider text-dtx-muted">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        type={type}
        className={`mt-1 w-full bg-dtx-bg/60 border border-dtx-border/60 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-dtx-gold/60 ${mono ? "font-mono" : ""}`}
      />
    </label>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <label className="block">
      <span className="text-[11px] uppercase tracking-wider text-dtx-muted">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full bg-dtx-bg/60 border border-dtx-border/60 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-dtx-gold/60"
      >
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

function AmountInput({ value, onChange, balance, remaining, max, min }: { value: string; onChange: (v: string) => void; balance: number; remaining: number; max: number; min?: number }) {
  return (
    <label className="block">
      <span className="text-[11px] uppercase tracking-wider text-dtx-muted flex items-center justify-between">
        <span>Amount (USD){min ? ` · min $${min}` : ""}</span>
        <span className="text-dtx-muted">balance ${balance.toFixed(2)} · daily ${remaining.toFixed(0)}</span>
      </span>
      <div className="relative mt-1">
        <input
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
          placeholder="0.00"
          inputMode="decimal"
          className="w-full bg-dtx-bg/60 border border-dtx-border/60 rounded-md pl-7 pr-16 py-2 font-mono tabular-nums text-sm focus:outline-none focus:border-dtx-gold/60"
        />
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-dtx-muted text-sm">$</span>
        <button
          type="button"
          onClick={() => onChange(String(Math.max(0, max).toFixed(2)))}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] uppercase tracking-wider px-2 py-1 rounded bg-dtx-gold/15 text-dtx-gold border border-dtx-gold/30"
        >
          Max
        </button>
      </div>
    </label>
  );
}

function FeeBlock({ fee, net, processing }: { fee: number; net: number; processing: string }) {
  return (
    <div className="rounded-lg bg-white/[0.02] border border-dtx-border/60 px-3 py-2.5 text-[12px] space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-dtx-muted">Fee</span>
        <span className="font-mono tabular-nums">${fee.toFixed(2)}</span>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-dtx-muted">You receive</span>
        <span className="font-mono tabular-nums text-emerald-300">${net.toFixed(2)}</span>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-dtx-muted">Processing</span>
        <span className="text-white/80">{processing}</span>
      </div>
    </div>
  );
}
