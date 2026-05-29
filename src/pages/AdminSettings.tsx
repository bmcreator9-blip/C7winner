import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, CheckCircle2, XCircle, AlertTriangle, ArrowRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import PaymentGatewayKeys from "@/components/admin/PaymentGatewayKeys";
import LedgerVaultToken from "@/components/admin/LedgerVaultToken";

type Status = "complete" | "action_needed" | "review_needed";
type Item = {
  id: string;
  label: string;
  description: string;
  status: Status;
  detail?: string;
  fix_path?: string;
  critical?: boolean;
};
type Section = { name: string; items: Item[] };
type Resp = {
  sections: Section[];
  summary: { total: number; complete: number; critical: number; review: number; percent: number };
  generated_at: string;
};

const STATUS_STYLES: Record<Status, { badge: string; icon: any; label: string; ring: string }> = {
  complete: {
    badge: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/30",
    icon: CheckCircle2,
    label: "Complete",
    ring: "ring-emerald-400/20",
  },
  action_needed: {
    badge: "bg-rose-500/15 text-rose-300 ring-rose-400/40",
    icon: XCircle,
    label: "Action Needed",
    ring: "ring-rose-400/30",
  },
  review_needed: {
    badge: "bg-amber-500/15 text-amber-300 ring-amber-400/40",
    icon: AlertTriangle,
    label: "Review Needed",
    ring: "ring-amber-400/30",
  },
};

export default function AdminSettings() {
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: res, error: err } = await supabase.functions.invoke("admin-onboarding-check", {
        method: "POST",
      });
      if (err) throw err;
      setData(res as Resp);
    } catch (e: any) {
      setError(e.message ?? "Failed to load checklist");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="min-h-screen text-white" style={{ background: "#0a0a1a" }}>
      <div className="max-w-5xl mx-auto px-4 md:px-8 py-8">
        <header className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <div className="text-[10px] uppercase tracking-[0.2em] text-white/40">Admin · Platform Setup</div>
            <h1 className="text-2xl md:text-3xl font-bold mt-1">Onboarding Checklist</h1>
            <p className="text-sm text-white/50 mt-1">
              Pre-launch readiness across wallets, payments, security, SEO and games.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/admin"
              className="text-xs px-3 py-2 rounded-md ring-1 ring-white/10 hover:bg-white/5 transition"
            >
              ← Admin
            </Link>
            <Button size="sm" variant="secondary" onClick={load} disabled={loading} className="gap-2">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </header>

        {loading && !data && (
          <div className="flex items-center justify-center py-24 text-white/40">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        )}

        {error && (
          <div className="rounded-xl ring-1 ring-rose-400/30 bg-rose-500/10 text-rose-200 p-4 text-sm">
            {error}
          </div>
        )}

        {data && (
          <>
            {/* Progress bar */}
            <div className="rounded-2xl ring-1 ring-white/10 bg-white/[0.02] p-5 mb-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="text-sm font-semibold">
                  Platform Setup:{" "}
                  <span className="text-white">{data.summary.complete}/{data.summary.total}</span>{" "}
                  complete
                </div>
                <div className="text-2xl font-bold tabular-nums">{data.summary.percent}%</div>
              </div>
              <div className="mt-3 h-2.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{
                    width: `${data.summary.percent}%`,
                    background:
                      "linear-gradient(90deg, hsl(160 80% 50%), hsl(50 95% 55%), hsl(20 90% 55%))",
                  }}
                />
              </div>
            </div>

            {/* Summary cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-8">
              <SummaryCard
                tint="rose"
                emoji="🔴"
                value={data.summary.critical}
                label="Critical items need attention"
              />
              <SummaryCard
                tint="amber"
                emoji="🟡"
                value={data.summary.review}
                label="Items recommended"
              />
              <SummaryCard
                tint="emerald"
                emoji="✅"
                value={data.summary.complete}
                label="Items complete"
              />
            </div>

            {/* Sections */}
            <div className="space-y-6">
              {data.sections.map((section, idx) => (
                <section key={section.name}>
                  <h2 className="text-[11px] uppercase tracking-[0.18em] text-white/40 mb-2">
                    Section {idx + 1} · {section.name}
                  </h2>
                  <div className="rounded-2xl ring-1 ring-white/10 bg-white/[0.02] divide-y divide-white/[0.06]">
                    {section.items.map((item) => (
                      <ChecklistRow key={item.id} item={item} />
                    ))}
                  </div>
                </section>
              ))}
            </div>

            <PaymentGatewayKeys />
            <LedgerVaultToken />

            <p className="text-[10px] text-white/30 text-center mt-8">
              Last checked {new Date(data.generated_at).toLocaleString()}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function SummaryCard({
  tint, emoji, value, label,
}: { tint: "rose" | "amber" | "emerald"; emoji: string; value: number; label: string }) {
  const tints: Record<string, string> = {
    rose: "ring-rose-400/30 bg-rose-500/10 text-rose-200",
    amber: "ring-amber-400/30 bg-amber-500/10 text-amber-200",
    emerald: "ring-emerald-400/30 bg-emerald-500/10 text-emerald-200",
  };
  return (
    <div className={`rounded-2xl ring-1 ${tints[tint]} p-4 flex items-center gap-3`}>
      <div className="text-2xl">{emoji}</div>
      <div className="leading-tight">
        <div className="text-2xl font-bold tabular-nums">{value}</div>
        <div className="text-xs opacity-80">{label}</div>
      </div>
    </div>
  );
}

function ChecklistRow({ item }: { item: Item }) {
  const s = STATUS_STYLES[item.status];
  const Icon = s.icon;
  return (
    <div className="flex flex-wrap items-start gap-3 p-4">
      <div className={`mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-full ring-1 ${s.ring}`}>
        <Icon className={`h-4 w-4 ${item.status === "complete" ? "text-emerald-400" : item.status === "action_needed" ? "text-rose-400" : "text-amber-400"}`} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-sm font-semibold">{item.label}</div>
          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ring-1 ${s.badge}`}>
            {s.label}
          </span>
        </div>
        <p className="text-xs text-white/55 mt-0.5">{item.description}</p>
        {item.detail && (
          <p className="text-[11px] text-white/35 mt-1 font-mono break-all">{item.detail}</p>
        )}
      </div>
      {item.fix_path && item.status !== "complete" && (
        <Link
          to={item.fix_path}
          className="text-[11px] inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-white/5 hover:bg-white/10 ring-1 ring-white/10 transition"
        >
          Fix Now <ArrowRight className="h-3 w-3" />
        </Link>
      )}
    </div>
  );
}
