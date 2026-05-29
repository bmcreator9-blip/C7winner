import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Shield, Loader2, Save, AlertOctagon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export default function DtxResponsibleGamingPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [depositLimit, setDepositLimit] = useState("");
  const [lossLimit, setLossLimit] = useState("");
  const [sessionMin, setSessionMin] = useState("");
  const [excludeDays, setExcludeDays] = useState("");
  const [excludedUntil, setExcludedUntil] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.rpc("get_my_rg_settings");
      const row = Array.isArray(data) ? data[0] : data;
      if (row) {
        setDepositLimit(row.daily_deposit_limit?.toString() ?? "");
        setLossLimit(row.daily_loss_limit?.toString() ?? "");
        setSessionMin(row.session_time_limit?.toString() ?? "");
        setExcludedUntil(row.self_excluded_until ?? null);
      }
      setLoading(false);
    })();
  }, []);

  const save = async () => {
    setSaving(true);
    const { error } = await supabase.rpc("upsert_my_rg_settings", {
      p_daily_deposit: depositLimit ? Number(depositLimit) : null,
      p_daily_loss: lossLimit ? Number(lossLimit) : null,
      p_session_minutes: sessionMin ? Number(sessionMin) : null,
      p_self_excluded_until: excludedUntil,
    });
    if (error) toast.error(error.message); else toast.success("Limits saved");
    setSaving(false);
  };

  const selfExclude = async () => {
    const days = Number(excludeDays);
    if (!days || days < 1) return toast.error("Enter days");
    if (!confirm(`Self-exclude for ${days} days? You won't be able to play during this period.`)) return;
    const until = new Date(Date.now() + days * 86400_000).toISOString();
    setExcludedUntil(until);
    setSaving(true);
    const { error } = await supabase.rpc("upsert_my_rg_settings", {
      p_daily_deposit: depositLimit ? Number(depositLimit) : null,
      p_daily_loss: lossLimit ? Number(lossLimit) : null,
      p_session_minutes: sessionMin ? Number(sessionMin) : null,
      p_self_excluded_until: until,
    });
    if (error) toast.error(error.message); else toast.success(`Self-excluded until ${new Date(until).toLocaleDateString()}`);
    setSaving(false);
  };

  if (loading) return <div className="min-h-screen bg-dtx-bg flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-white/40" /></div>;

  return (
    <div className="min-h-screen bg-dtx-bg text-dtx-text pb-20">
      <header className="sticky top-0 z-20 bg-dtx-bg/95 backdrop-blur border-b border-white/10">
        <div className="flex items-center gap-3 px-4 py-3">
          <Link to="/dtx" className="p-2 -ml-2 rounded-lg hover:bg-white/5"><ArrowLeft className="h-5 w-5" /></Link>
          <h1 className="text-lg font-bold flex items-center gap-2"><Shield className="h-5 w-5 text-emerald-400" /> Responsible Gaming</h1>
        </div>
      </header>

      <div className="px-4 py-4 max-w-2xl mx-auto space-y-4">
        {excludedUntil && new Date(excludedUntil) > new Date() && (
          <div className="rounded-xl bg-red-500/15 border border-red-500/40 p-4 flex gap-3">
            <AlertOctagon className="h-5 w-5 text-red-400 shrink-0" />
            <div>
              <h3 className="font-semibold text-red-300">Self-excluded</h3>
              <p className="text-sm text-white/70">Until {new Date(excludedUntil).toLocaleString()}</p>
            </div>
          </div>
        )}

        <section className="rounded-2xl bg-white/5 border border-white/10 p-4 space-y-3">
          <h2 className="font-bold">Daily Limits</h2>
          <Field label="Daily deposit limit (USD)" value={depositLimit} onChange={setDepositLimit} placeholder="No limit" />
          <Field label="Daily loss limit (USD)" value={lossLimit} onChange={setLossLimit} placeholder="No limit" />
          <Field label="Session time limit (minutes)" value={sessionMin} onChange={setSessionMin} placeholder="No limit" />
          <button onClick={save} disabled={saving} className="w-full py-2.5 rounded-xl bg-dtx-gold text-black font-semibold disabled:opacity-50 flex items-center justify-center gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Save className="h-4 w-4" /> Save limits</>}
          </button>
        </section>

        <section className="rounded-2xl bg-red-500/5 border border-red-500/20 p-4 space-y-3">
          <h2 className="font-bold text-red-300">Self-exclusion</h2>
          <p className="text-xs text-white/60">Block access to all games for a chosen period. This cannot be undone early.</p>
          <Field label="Exclude me for (days)" value={excludeDays} onChange={setExcludeDays} placeholder="e.g. 30" />
          <button onClick={selfExclude} disabled={saving || !excludeDays} className="w-full py-2.5 rounded-xl bg-red-500/80 text-white font-semibold disabled:opacity-50">
            Self-exclude
          </button>
        </section>

        <p className="text-xs text-white/50 text-center">Need help? Contact support · BeGambleAware.org</p>
      </div>
    </div>
  );
}

function Field({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="block">
      <span className="text-xs text-white/60">{label}</span>
      <input type="number" min="0" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="mt-1 w-full rounded-lg bg-black/30 border border-white/10 px-3 py-2 text-sm outline-none focus:border-dtx-gold/50" />
    </label>
  );
}
