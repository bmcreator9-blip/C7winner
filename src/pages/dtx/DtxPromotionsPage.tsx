import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Gift, Sparkles, Trophy, Crown, Inbox, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useDtxBalance } from "@/hooks/useDtxBalance";
import { useDtxStore } from "@/store/dtxStore";
import { useBonusClaims } from "@/hooks/useBonusClaims";
import {
  PageShell, CompactHeader, SegmentedTabs, SectionTitle, EmptyState, Card, StatCard,
} from "@/components/dtx/shell";

type Tab = "active" | "available" | "history";

interface Campaign {
  id: string;
  name: string;
  amount: number;
  wagering_req: number;
  expiry: string | null;
  claimed_count: number;
  max_users: number;
  my_claim_id: string | null;
  my_status: string | null;
}

const TABS: { id: Tab; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "available", label: "Available" },
  { id: "history", label: "History" },
];

export default function DtxPromotionsPage() {
  useDtxBalance();
  const navigate = useNavigate();
  const balance = useDtxStore((s) => s.balance);
  const { active, completed, totalActiveAmount, loading: loadingClaims, refetch } = useBonusClaims();

  const [tab, setTab] = useState<Tab>("active");
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState(true);
  const [claiming, setClaiming] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setLoadingCampaigns(true);
      try {
        const { data, error } = await supabase
          .rpc("list_promotions_with_status");
        if (error) throw error;
        setCampaigns(((data ?? []) as any[]).slice(0, 20));
      } catch (e: any) {
        // Table may not exist or RLS hides it — soft fail
        setCampaigns([]);
      } finally {
        setLoadingCampaigns(false);
      }
    })();
  }, []);

  const claim = async (c: Campaign) => {
    setClaiming(c.id);
    try {
      const { error } = await supabase.rpc("claim_promotion", { p_campaign_id: c.id });
      if (error) throw error;
      toast.success(`${c.name} claimed`);
      await refetch();
      setTab("active");
    } catch (e: any) {
      toast.error(e?.message ?? "Could not claim bonus");
    } finally {
      setClaiming(null);
    }
  };

  return (
    <PageShell>
      <CompactHeader title="Bonuses" subtitle="Promotions, missions and rewards." balance={balance} backTo={null} />

      <div className="px-4 pt-4 grid grid-cols-3 gap-2">
        <StatCard label="Active" value={String(active.length)} tone="mint" />
        <StatCard label="Locked" value={`$${totalActiveAmount.toFixed(0)}`} tone="gold" />
        <StatCard label="Claimed" value={String(completed.length)} />
      </div>

      <div className="mt-3">
        <SegmentedTabs<Tab>
          tabs={TABS.map((t) => ({
            ...t,
            count: t.id === "active" ? active.length : t.id === "history" ? completed.length : campaigns.length,
          }))}
          value={tab}
          onChange={setTab}
        />
      </div>

      {tab === "active" && (
        <div className="px-4 pt-4 space-y-2.5">
          {loadingClaims && <Loader2 className="h-4 w-4 animate-spin mx-auto my-6 text-dtx-muted" />}
          {!loadingClaims && active.length === 0 && (
            <EmptyState
              icon={<Sparkles className="h-6 w-6" style={{ color: "hsl(var(--dtx-mint))" }} />}
              title="No active bonuses"
              description="Claim an available bonus to start your wagering progress."
              ctaLabel="Browse bonuses"
              onCta={() => setTab("available")}
            />
          )}
          {active.map((b) => {
            const pct = b.wagering_req > 0 ? Math.min(100, (b.wagered_so_far / b.wagering_req) * 100) : 0;
            return (
              <Card key={b.id} glow="mint">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-black truncate" style={{ fontFamily: "Syne, sans-serif" }}>
                      {b.campaign_name ?? "Bonus"}
                    </div>
                    <div className="text-[10px] text-dtx-muted uppercase tracking-wider mt-0.5">
                      Status · {b.status}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-black tabular-nums"
                      style={{ fontFamily: "Space Mono, monospace", color: "hsl(var(--dtx-gold))" }}>
                      ${b.amount.toFixed(2)}
                    </div>
                  </div>
                </div>
                <div className="mt-3">
                  <div className="flex justify-between text-[10px] text-dtx-muted mb-1 tabular-nums">
                    <span>Wagering</span>
                    <span>${b.wagered_so_far.toFixed(0)} / ${b.wagering_req.toFixed(0)}</span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "hsl(var(--dtx-border) / 0.4)" }}>
                    <div
                      className="h-full transition-all"
                      style={{ width: `${pct}%`, background: "var(--dtx-gradient-cta)" }}
                    />
                  </div>
                  <div className="text-[10px] text-dtx-mint font-black mt-1.5 text-right tabular-nums">
                    {pct.toFixed(0)}%
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {tab === "available" && (
        <div className="px-4 pt-4 space-y-2.5">
          {loadingCampaigns && <Loader2 className="h-4 w-4 animate-spin mx-auto my-6 text-dtx-muted" />}
          {!loadingCampaigns && campaigns.length === 0 && (
            <EmptyState
              icon={<Gift className="h-6 w-6" style={{ color: "hsl(var(--dtx-gold))" }} />}
              title="No bonuses right now"
              description="Check back later for new promotions, missions and deposit boosts."
              ctaLabel="Go to games"
              ctaTo="/dtx/games"
            />
          )}
          {campaigns.map((c) => (
            <Card key={c.id} glow="gold">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <div className="text-2xl">🎁</div>
                    <div className="text-sm font-black" style={{ fontFamily: "Syne, sans-serif" }}>
                      {c.name}
                    </div>
                  </div>
                  <div className="flex gap-3 mt-2 text-[10px] uppercase tracking-wider text-dtx-muted">
                    <span>Up to <span className="text-dtx-gold font-black">${Number(c.amount).toFixed(0)}</span></span>
                    <span>${Number(c.wagering_req).toFixed(0)} wager</span>
                    <span>{c.claimed_count}/{c.max_users}</span>
                  </div>
                </div>
                <button
                  onClick={() => claim(c)}
                  disabled={claiming === c.id}
                  className="shrink-0 px-3 py-2 rounded-xl text-[11px] font-black uppercase tracking-wider disabled:opacity-50 transition-transform active:scale-95"
                  style={{ background: "var(--dtx-gradient-cta)", color: "hsl(var(--dtx-bg))" }}
                >
                  {claiming === c.id ? "…" : "Claim"}
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === "history" && (
        <div className="px-4 pt-4 space-y-2">
          {completed.length === 0 ? (
            <EmptyState
              icon={<Inbox className="h-6 w-6" style={{ color: "hsl(var(--dtx-muted))" }} />}
              title="No completed bonuses"
              description="Once a bonus finishes wagering or expires, it shows up here."
            />
          ) : completed.map((b) => (
            <Card key={b.id}>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">{b.campaign_name ?? "Bonus"}</div>
                  <div className="text-[10px] text-dtx-muted uppercase tracking-wider mt-0.5">{b.status}</div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-black tabular-nums"
                    style={{ fontFamily: "Space Mono, monospace", color: "hsl(var(--dtx-gold))" }}>
                    ${b.amount.toFixed(2)}
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <SectionTitle eyebrow="More rewards" title="Loyalty & Referrals" />
      <div className="px-4 pb-6 grid grid-cols-2 gap-3">
        <Card onClick={() => navigate("/dtx/vip")} glow="gold">
          <Crown className="h-5 w-5 mb-2" style={{ color: "hsl(var(--dtx-gold))" }} />
          <div className="text-sm font-black" style={{ fontFamily: "Syne, sans-serif" }}>VIP Club</div>
          <div className="text-[10px] text-dtx-muted mt-0.5">Cashback & tier rewards</div>
        </Card>
        <Card onClick={() => navigate("/dtx/refer")} glow="mint">
          <Trophy className="h-5 w-5 mb-2" style={{ color: "hsl(var(--dtx-mint))" }} />
          <div className="text-sm font-black" style={{ fontFamily: "Syne, sans-serif" }}>Refer & Earn</div>
          <div className="text-[10px] text-dtx-muted mt-0.5">10% of friend's NGR</div>
        </Card>
      </div>
    </PageShell>
  );
}
