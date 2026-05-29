import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowDownToLine, ArrowUpFromLine, Dice5, Gift, Inbox, RefreshCw, Loader2, Copy,
  Trophy, Minus, Plus, Coins,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useDtxBalance } from "@/hooks/useDtxBalance";
import { useDtxStore } from "@/store/dtxStore";
import { useProfileStats } from "@/hooks/useProfileStats";
import {
  PageShell, HeroBand, SegmentedTabs, SectionTitle, EmptyState, RowCard,
} from "@/components/dtx/shell";

type Tab = "ledger" | "deposits" | "withdrawals" | "bets" | "bonuses";
const PAGE_SIZE = 20;

interface DepositRow { id: string; chain: string; amount: number | null; status: string; tx_hash: string | null; created_at: string; tx_code: string; }
interface WithdrawalRow { id: string; method: string; amount_usd: number; net_usd: number | null; fee: number | null; status: string; tx_reference: string | null; created_at: string; }
interface BetRow { id: string; game_type: string; bet_amount: number; payout: number | null; profit: number | null; is_win: boolean | null; created_at: string; }
interface BonusRow { id: string; amount: number; status: string; wagered_so_far: number; wagering_req: number; claimed_at: string; bonus_campaigns?: { name?: string | null } | null; }
interface LedgerRow { id: string; type: string; amount: number; balance_before: number | null; balance_after: number | null; game_type: string | null; description: string | null; created_at: string; tx_code: string; }

const statusTone = (status: string) => {
  const s = status.toLowerCase();
  if (["credited", "completed", "confirmed", "active"].includes(s)) return { color: "hsl(var(--dtx-win))", bg: "hsl(var(--dtx-win) / 0.1)" };
  if (["rejected", "failed"].includes(s)) return { color: "hsl(var(--dtx-loss))", bg: "hsl(var(--dtx-loss) / 0.1)" };
  if (["processing", "approved"].includes(s)) return { color: "hsl(var(--dtx-mint))", bg: "hsl(var(--dtx-mint) / 0.1)" };
  return { color: "hsl(var(--dtx-gold))", bg: "hsl(var(--dtx-gold) / 0.1)" };
};

function StatusPill({ s }: { s: string }) {
  const t = statusTone(s);
  return (
    <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider"
      style={{ color: t.color, background: t.bg, border: `1px solid ${t.color.replace("hsl(", "hsl(").replace(")", " / 0.35)")}` }}>
      {s}
    </span>
  );
}

function fmtDate(iso: string) {
  try {
    return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch { return iso; }
}

const TABS: { id: Tab; label: string }[] = [
  { id: "ledger", label: "All" },
  { id: "deposits", label: "Deposits" },
  { id: "withdrawals", label: "Payouts" },
  { id: "bets", label: "Bets" },
  { id: "bonuses", label: "Bonuses" },
];

const LEDGER_META: Record<string, { label: string; icon: any; tone: "mint" | "gold" | "win" | "loss" }> = {
  deposit: { label: "Deposit", icon: ArrowDownToLine, tone: "mint" },
  withdraw: { label: "Withdraw", icon: ArrowUpFromLine, tone: "gold" },
  withdrawal: { label: "Withdraw", icon: ArrowUpFromLine, tone: "gold" },
  withdrawal_refund: { label: "Refund", icon: ArrowDownToLine, tone: "mint" },
  bet: { label: "Bet", icon: Minus, tone: "loss" },
  win: { label: "Win", icon: Trophy, tone: "win" },
  bonus: { label: "Bonus", icon: Gift, tone: "gold" },
  welcome_bonus: { label: "Welcome Bonus", icon: Gift, tone: "gold" },
  admin_credit: { label: "Admin Credit", icon: Plus, tone: "mint" },
  admin_adjustment: { label: "Adjustment", icon: Coins, tone: "gold" },
  reconciliation: { label: "Reconciliation", icon: Coins, tone: "gold" },
  reversal: { label: "Reversal", icon: RefreshCw, tone: "gold" },
  sports_bet: { label: "Sports Bet", icon: Minus, tone: "loss" },
};

const toneColor = (tone: "mint" | "gold" | "win" | "loss") =>
  tone === "win" ? "hsl(var(--dtx-win))" :
  tone === "loss" ? "hsl(var(--dtx-loss))" :
  tone === "gold" ? "hsl(var(--dtx-gold))" :
  "hsl(var(--dtx-mint))";

export default function DtxWalletPage() {
  useDtxBalance();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const balance = useDtxStore((s) => s.balance);
  const { stats } = useProfileStats();

  // Verify Stripe top-up on return from Checkout
  useEffect(() => {
    if (searchParams.get("topup") !== "success") return;
    const sessionId = searchParams.get("session_id");
    const toastId = toast.loading("Verifying payment…");
    (async () => {
      try {
        if (sessionId) {
          await supabase.functions.invoke("verify-stripe-payment", {
            body: { session_id: sessionId, payment_intent_id: sessionId },
          });
        }
        toast.success("Payment successful! Balance updated.", { id: toastId });
      } catch (e: any) {
        toast.error(e?.message || "Could not verify payment", { id: toastId });
      } finally {
        const next = new URLSearchParams(searchParams);
        next.delete("topup"); next.delete("session_id");
        setSearchParams(next, { replace: true });
        window.dispatchEvent(new CustomEvent("dtx:balance-updated"));
      }
    })();
  }, [searchParams, setSearchParams]);

  const [tab, setTab] = useState<Tab>("ledger");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [deposits, setDeposits] = useState<DepositRow[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRow[]>([]);
  const [bets, setBets] = useState<BetRow[]>([]);
  const [bonuses, setBonuses] = useState<BonusRow[]>([]);
  const [totalRows, setTotalRows] = useState(0);

  const fetchPage = useCallback(async () => {
    setLoading(true);
    const from = page * PAGE_SIZE, to = from + PAGE_SIZE - 1;
    try {
      if (tab === "ledger") {
        const { data, count, error } = await supabase.from("casino_transactions")
          .select("id,type,amount,balance_before,balance_after,game_type,description,created_at,tx_code", { count: "exact" })
          .order("created_at", { ascending: false }).range(from, to);
        if (error) throw error;
        setLedger((data ?? []) as LedgerRow[]); setTotalRows(count ?? 0);
      } else if (tab === "deposits") {
        const { data, count, error } = await supabase.from("crypto_deposits")
          .select("id,chain,amount,status,tx_hash,created_at,tx_code", { count: "exact" })
          .order("created_at", { ascending: false }).range(from, to);
        if (error) throw error;
        setDeposits((data ?? []) as DepositRow[]); setTotalRows(count ?? 0);
      } else if (tab === "withdrawals") {
        const { data, error } = await supabase.rpc("get_user_withdrawal_summary");
        if (error) throw error;
        const recent = ((data as any)?.recent ?? []) as WithdrawalRow[];
        setWithdrawals(recent.slice(from, to + 1)); setTotalRows(recent.length);
      } else if (tab === "bets") {
        const { data, count, error } = await supabase.from("casino_bets")
          .select("id,game_type,bet_amount,payout,profit,is_win,created_at", { count: "exact" })
          .order("created_at", { ascending: false }).range(from, to);
        if (error) throw error;
        setBets((data ?? []) as BetRow[]); setTotalRows(count ?? 0);
      } else {
        const { data, count, error } = await supabase.from("bonus_claims")
          .select("id,amount,status,wagered_so_far,wagering_req,claimed_at,bonus_campaigns(name)", { count: "exact" })
          .order("claimed_at", { ascending: false }).range(from, to);
        if (error) throw error;
        setBonuses((data as any) ?? []); setTotalRows(count ?? 0);
      }
    } catch (e: any) {
      toast.error(e?.message || "Failed to load history");
    } finally { setLoading(false); }
  }, [tab, page]);

  useEffect(() => { setPage(0); }, [tab]);
  useEffect(() => { void fetchPage(); }, [fetchPage]);

  // Refresh ledger when balance updates (win/loss/deposit/withdraw)
  useEffect(() => {
    const handler = () => { if (tab === "ledger" && page === 0) void fetchPage(); };
    window.addEventListener("dtx:balance-updated", handler);
    return () => window.removeEventListener("dtx:balance-updated", handler);
  }, [tab, page, fetchPage]);

  const copy = async (s: string) => { try { await navigator.clipboard.writeText(s); toast.success("Copied"); } catch {} };

  const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));

  return (
    <PageShell>
      <HeroBand
        eyebrow="My Wallet"
        title="Treasury"
        subtitle="Deposit, withdraw and review every transaction."
        balance={balance}
        ctaLabel="Deposit"
        ctaTo="/dtx/deposit"
        secondaryLabel="Withdraw"
        secondaryTo="/dtx/withdraw"
        metrics={[
          { label: "Deposited", value: `$${stats.total_deposited.toFixed(0)}`, tone: "mint" },
          { label: "Withdrawn", value: `$${stats.total_withdrawn.toFixed(0)}`, tone: "gold" },
          { label: "Net P/L", value: `${stats.net_profit >= 0 ? "+" : ""}$${stats.net_profit.toFixed(0)}`, tone: stats.net_profit >= 0 ? "win" : "loss" },
        ]}
      />

      <div className="px-4 mt-4 grid grid-cols-3 gap-2">
        <button
          onClick={() => navigate("/dtx/coin-packs")}
          className="flex flex-col items-center justify-center gap-1 px-2 py-3 rounded-2xl font-black text-[11px] uppercase tracking-wider transition-transform active:scale-95"
          style={{ background: "var(--dtx-gradient-cta)", color: "hsl(var(--dtx-bg))", boxShadow: "0 6px 18px hsl(var(--dtx-mint) / 0.3)" }}
        >
          <Coins className="h-4 w-4" /> Card
        </button>
        <button
          onClick={() => navigate("/dtx/deposit")}
          className="flex flex-col items-center justify-center gap-1 px-2 py-3 rounded-2xl font-black text-[11px] uppercase tracking-wider transition-transform active:scale-95"
          style={{ background: "hsl(var(--dtx-panel))", color: "hsl(var(--dtx-text))", border: "1px solid hsl(var(--dtx-mint) / 0.35)" }}
        >
          <ArrowDownToLine className="h-4 w-4" /> Crypto
        </button>
        <button
          onClick={() => navigate("/dtx/withdraw")}
          className="flex flex-col items-center justify-center gap-1 px-2 py-3 rounded-2xl font-black text-[11px] uppercase tracking-wider transition-transform active:scale-95"
          style={{ background: "hsl(var(--dtx-panel))", color: "hsl(var(--dtx-text))", border: "1px solid hsl(var(--dtx-mint) / 0.35)" }}
        >
          <ArrowUpFromLine className="h-4 w-4" /> Withdraw
        </button>
      </div>

      <div className="mt-4">
        <SegmentedTabs<Tab> tabs={TABS} value={tab} onChange={setTab} />
      </div>

      <div className="flex items-center justify-between px-4 pt-3">
        <SectionTitleLite label={`Recent ${tab}`} />
        <button onClick={() => fetchPage()} className="p-1.5 rounded-lg hover:bg-white/5" aria-label="Refresh">
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin text-dtx-muted" /> : <RefreshCw className="h-3.5 w-3.5 text-dtx-muted" />}
        </button>
      </div>

      <div className="px-4 space-y-2">
        {tab === "ledger" && ledger.map((r) => {
          const meta = LEDGER_META[r.type] ?? { label: r.type, icon: Coins, tone: "gold" as const };
          const Icon = meta.icon;
          const positive = Number(r.amount) >= 0;
          const tone = meta.tone;
          const color = toneColor(tone);
          return (
            <RowCard
              key={r.id}
              icon={<Icon className="h-4 w-4" style={{ color }} />}
              title={
                <span>
                  {meta.label}
                  {r.game_type && <span className="text-[10px] text-dtx-muted ml-1 capitalize">· {r.game_type.replace(/_/g, " ")}</span>}
                </span>
              }
              subtitle={
                <span>
                  {fmtDate(r.created_at)}
                  {r.balance_after !== null && (
                    <span className="text-dtx-muted"> · bal ${Number(r.balance_after).toFixed(2)}</span>
                  )}
                </span>
              }
              right={
                <div className="text-right">
                  <div className="text-xs tabular-nums font-bold" style={{ color, fontFamily: "Space Mono, monospace" }}>
                    {positive ? "+" : ""}${Number(r.amount).toFixed(2)}
                  </div>
                  {r.balance_before !== null && r.balance_after !== null && (
                    <div className="text-[10px] text-dtx-muted tabular-nums">
                      ${Number(r.balance_before).toFixed(2)} → ${Number(r.balance_after).toFixed(2)}
                    </div>
                  )}
                </div>
              }
            />
          );
        })}

        {tab === "deposits" && deposits.map((d) => (
          <RowCard
            key={d.id}
            icon={<ArrowDownToLine className="h-4 w-4" style={{ color: "hsl(var(--dtx-mint))" }} />}
            title={<span>+${Number(d.amount ?? 0).toFixed(2)} <span className="text-[10px] text-dtx-muted ml-1">{d.chain}</span></span>}
            subtitle={fmtDate(d.created_at)}
            right={
              <div className="flex items-center gap-2">
                <StatusPill s={d.status} />
                {d.tx_hash && (
                  <button onClick={() => copy(d.tx_hash!)} className="p-1 hover:bg-white/10 rounded" aria-label="Copy tx">
                    <Copy className="h-3 w-3 text-dtx-muted" />
                  </button>
                )}
              </div>
            }
          />
        ))}
        {tab === "withdrawals" && withdrawals.map((w) => (
          <RowCard
            key={w.id}
            icon={<ArrowUpFromLine className="h-4 w-4" style={{ color: "hsl(var(--dtx-gold))" }} />}
            title={<span>−${Number(w.amount_usd).toFixed(2)} <span className="text-[10px] text-dtx-muted ml-1">{w.method}</span></span>}
            subtitle={`${fmtDate(w.created_at)}${w.fee ? ` • fee $${Number(w.fee).toFixed(2)}` : ""}`}
            right={<StatusPill s={w.status} />}
          />
        ))}
        {tab === "bets" && bets.map((b) => (
          <RowCard
            key={b.id}
            icon={<Dice5 className="h-4 w-4" style={{ color: "hsl(var(--dtx-mint))" }} />}
            title={<span className="capitalize">{b.game_type.replace(/_/g, " ")}</span>}
            subtitle={fmtDate(b.created_at)}
            right={
              <div className="text-right">
                <div className="text-xs tabular-nums" style={{ color: b.is_win ? "hsl(var(--dtx-win))" : "hsl(var(--dtx-loss))", fontFamily: "Space Mono, monospace" }}>
                  {b.is_win ? "+" : ""}${Number(b.profit ?? -b.bet_amount).toFixed(2)}
                </div>
                <div className="text-[10px] text-dtx-muted tabular-nums">bet ${Number(b.bet_amount).toFixed(2)}</div>
              </div>
            }
          />
        ))}
        {tab === "bonuses" && bonuses.map((b) => {
          const pct = b.wagering_req > 0 ? Math.min(100, (b.wagered_so_far / b.wagering_req) * 100) : 0;
          return (
            <RowCard
              key={b.id}
              icon={<Gift className="h-4 w-4" style={{ color: "hsl(var(--dtx-gold))" }} />}
              title={<span>{b.bonus_campaigns?.name ?? "Bonus"} <span className="text-[10px] text-dtx-muted ml-1">${Number(b.amount).toFixed(2)}</span></span>}
              subtitle={
                <span>
                  Wagering {pct.toFixed(0)}% • ${Number(b.wagered_so_far).toFixed(0)} / ${Number(b.wagering_req).toFixed(0)}
                </span>
              }
              right={<StatusPill s={b.status} />}
            />
          );
        })}

        {!loading && (
          (tab === "ledger" && ledger.length === 0) ||
          (tab === "deposits" && deposits.length === 0) ||
          (tab === "withdrawals" && withdrawals.length === 0) ||
          (tab === "bets" && bets.length === 0) ||
          (tab === "bonuses" && bonuses.length === 0)
        ) && (
          <EmptyState
            icon={<Inbox className="h-6 w-6" style={{ color: "hsl(var(--dtx-mint))" }} />}
            title={tab === "ledger" ? "No activity yet" : `No ${tab} yet`}
            description={tab === "ledger" ? "Every deposit, bet, win and withdrawal will appear here." : tab === "deposits" ? "Fund your wallet to start playing." : tab === "withdrawals" ? "Cash out anytime — TRC20, ERC20 or UPI." : tab === "bets" ? "Place your first bet to see history here." : "Claim a promotion to start a bonus."}
            ctaLabel={tab === "ledger" ? "Deposit now" : tab === "deposits" ? "Deposit now" : tab === "withdrawals" ? "Withdraw" : tab === "bets" ? "Browse games" : "Open Bonuses"}
            ctaTo={tab === "ledger" ? "/dtx/deposit" : tab === "deposits" ? "/dtx/deposit" : tab === "withdrawals" ? "/dtx/withdraw" : tab === "bets" ? "/dtx/games" : "/dtx/promotions"}
          />
        )}
      </div>

      {totalRows > PAGE_SIZE && (
        <div className="flex items-center justify-between px-4 mt-3">
          <button disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-30"
            style={{ background: "hsl(var(--dtx-panel))", border: "1px solid hsl(var(--dtx-border) / 0.3)" }}>
            Previous
          </button>
          <div className="text-xs text-dtx-muted tabular-nums">{page + 1} / {totalPages}</div>
          <button disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)}
            className="px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-30"
            style={{ background: "hsl(var(--dtx-panel))", border: "1px solid hsl(var(--dtx-border) / 0.3)" }}>
            Next
          </button>
        </div>
      )}
      <div className="h-6" />
    </PageShell>
  );
}

function SectionTitleLite({ label }: { label: string }) {
  return (
    <div className="text-[10px] font-bold tracking-[3px] uppercase capitalize" style={{ color: "hsl(var(--dtx-mint))" }}>
      {label}
    </div>
  );
}
