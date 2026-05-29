import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import {
  LogOut, ShieldCheck, HeartPulse, FileCheck2, Save, Sparkles, ChevronRight,
  Crown, Trophy, Gift, Wallet as WalletIcon, Bot,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useDisplayCurrency } from "@/components/dtx/festive/currency";
import { toast } from "@/hooks/use-toast";
import { useDtxBalance } from "@/hooks/useDtxBalance";
import { useDtxStore } from "@/store/dtxStore";
import { useProfileStats } from "@/hooks/useProfileStats";
import {
  PageShell, HeroBand, SectionTitle, Card, StatCard, RowCard,
} from "@/components/dtx/shell";

export default function DtxSettingsPage() {
  useDtxBalance();
  const navigate = useNavigate();
  const balance = useDtxStore((s) => s.balance);
  const { stats } = useProfileStats();
  const { currency, setCurrency } = useDisplayCurrency();

  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [notif, setNotif] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { navigate("/login"); return; }
      setUserId(user.id);
      setEmail(user.email ?? "");
      const { data } = await supabase
        .from("profiles")
        .select("full_name, telegram_notifications_enabled")
        .eq("id", user.id).maybeSingle();
      if (data) {
        setName((data as any).full_name ?? "");
        setNotif((data as any).telegram_notifications_enabled ?? true);
      }
    })();
  }, [navigate]);

  const save = async () => {
    if (!userId) return;
    setSaving(true);
    const { error } = await supabase
      .from("profiles")
      .update({ full_name: name, telegram_notifications_enabled: notif } as any)
      .eq("id", userId);
    setSaving(false);
    if (error) toast({ title: "Save failed", description: error.message, variant: "destructive" });
    else toast({ title: "Profile saved" });
  };

  const logout = async () => {
    try {
      sessionStorage.removeItem("dtx_games_filters_v1");
      localStorage.removeItem("dtx_recent_games");
    } catch {}
    await supabase.auth.signOut();
    navigate("/", { replace: true });
  };

  const initial = (name || email || "C7").trim().charAt(0).toUpperCase();
  const memberSince = stats.member_since ? new Date(stats.member_since).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : "—";

  return (
    <PageShell>
      <HeroBand
        eyebrow="My Profile"
        title={name || email.split("@")[0] || "Player"}
        subtitle={`Member since ${memberSince}`}
        balance={balance}
        ctaLabel="Wallet"
        ctaTo="/dtx/wallet"
        secondaryLabel="Bonuses"
        secondaryTo="/dtx/promotions"
        right={
          <div
            className="w-14 h-14 rounded-full flex items-center justify-center text-xl font-black shrink-0"
            style={{
              background: "var(--dtx-gradient-cta)",
              color: "hsl(var(--dtx-bg))",
              boxShadow: "0 6px 18px hsl(var(--dtx-mint) / 0.4)",
              fontFamily: "Syne, sans-serif",
            }}
          >
            {initial}
          </div>
        }
      />

      <div className="px-4 pt-4 grid grid-cols-2 gap-2">
        <StatCard label="Wagered" value={`$${stats.total_wagered.toFixed(0)}`} tone="mint" hint={`${stats.bets_placed} bets`} />
        <StatCard label="Won" value={`$${stats.total_won.toFixed(0)}`} tone="gold" />
        <StatCard label="Deposited" value={`$${stats.total_deposited.toFixed(0)}`} />
        <StatCard label="Net P/L" value={`${stats.net_profit >= 0 ? "+" : ""}$${stats.net_profit.toFixed(0)}`} tone={stats.net_profit >= 0 ? "win" : "loss"} />
      </div>

      <SectionTitle eyebrow="Account" title="Personal info" />
      <div className="px-4">
        <Card>
          <Field label="Email">
            <div className="text-sm font-mono opacity-70 truncate">{email}</div>
          </Field>
          <Field label="Display name">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="How should we call you?"
              className="w-full bg-white/[0.04] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-dtx-mint transition"
            />
          </Field>
          <Field label="Display currency">
            <div className="flex gap-2">
              {(["USDT", "INR"] as const).map((c) => {
                const active = currency === c;
                return (
                  <button
                    key={c}
                    onClick={() => setCurrency(c)}
                    className="px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition"
                    style={{
                      background: active ? "var(--dtx-gradient-cta)" : "hsl(var(--dtx-panel))",
                      color: active ? "hsl(var(--dtx-bg))" : "hsl(var(--dtx-muted))",
                      border: active ? "none" : "1px solid hsl(var(--dtx-border) / 0.3)",
                    }}
                  >
                    {c === "INR" ? "₹ INR" : "$ USDT"}
                  </button>
                );
              })}
            </div>
          </Field>
          <Field label="Notifications">
            <label className="flex items-center gap-3 cursor-pointer select-none">
              <Toggle on={notif} onChange={setNotif} />
              <span className="text-xs text-dtx-muted">Email me about wins, deposits & promotions</span>
            </label>
          </Field>
          <button
            onClick={save}
            disabled={saving}
            className="w-full mt-2 px-4 py-3 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50 transition-transform active:scale-95"
            style={{ background: "var(--dtx-gradient-cta)", color: "hsl(var(--dtx-bg))" }}
          >
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : "Save changes"}
          </button>
        </Card>
      </div>

      <SectionTitle eyebrow="Quick" title="Shortcuts" />
      <div className="px-4 grid grid-cols-2 gap-3">
        <ShortcutCard icon={<WalletIcon className="h-5 w-5" />} label="Wallet" to="/dtx/wallet" />
        <ShortcutCard icon={<Gift className="h-5 w-5" />} label="Bonuses" to="/dtx/promotions" />
        <ShortcutCard icon={<Crown className="h-5 w-5" />} label="VIP" to="/dtx/vip" />
        <ShortcutCard icon={<Trophy className="h-5 w-5" />} label="Refer" to="/dtx/refer" />
      </div>

      <SectionTitle eyebrow="Account & Safety" title="More" />
      <div className="px-4 space-y-2">
        <NavRow to="/dtx/kyc" icon={<FileCheck2 className="h-4 w-4" />} label="KYC Verification" />
        <NavRow to="/dtx/responsible-gaming" icon={<HeartPulse className="h-4 w-4" />} label="Responsible Gaming" />
        <NavRow to="/dtx/provably-fair" icon={<ShieldCheck className="h-4 w-4" />} label="Provably Fair" />
        <NavRow to="/dtx/ai" icon={<Bot className="h-4 w-4" />} label="AI Assistant" />
        <NavRow to="/dtx/ai-dashboard" icon={<Sparkles className="h-4 w-4" />} label="AI Dashboard (Pro)" />
      </div>

      <div className="px-4 mt-5 pb-6">
        <button
          onClick={logout}
          className="w-full px-4 py-3 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition"
          style={{ background: "transparent", color: "hsl(var(--dtx-loss))", border: "1px solid hsl(var(--dtx-loss) / 0.4)" }}
        >
          <LogOut className="h-3.5 w-3.5" /> Logout
        </button>
      </div>
    </PageShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-3 last:mb-0">
      <div className="text-[10px] font-bold tracking-[2px] text-dtx-muted uppercase mb-1.5">{label}</div>
      {children}
    </div>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="relative w-11 h-6 rounded-full transition"
      style={{ background: on ? "hsl(var(--dtx-mint))" : "hsl(var(--dtx-border))" }}
    >
      <span
        className="absolute top-0.5 w-5 h-5 bg-white rounded-full transition-all shadow"
        style={{ left: on ? 22 : 2 }}
      />
    </button>
  );
}

function ShortcutCard({ icon, label, to }: { icon: React.ReactNode; label: string; to: string }) {
  const navigate = useNavigate();
  return (
    <Card onClick={() => navigate(to)} className="flex flex-col items-center gap-1.5 py-4">
      <div style={{ color: "hsl(var(--dtx-mint))" }}>{icon}</div>
      <div className="text-[11px] font-bold uppercase tracking-wider">{label}</div>
    </Card>
  );
}

function NavRow({ to, icon, label }: { to: string; icon: React.ReactNode; label: string }) {
  const navigate = useNavigate();
  return (
    <RowCard
      onClick={() => navigate(to)}
      icon={<span style={{ color: "hsl(var(--dtx-mint))" }}>{icon}</span>}
      title={label}
      right={<ChevronRight className="h-4 w-4 text-dtx-muted" />}
    />
  );
}
