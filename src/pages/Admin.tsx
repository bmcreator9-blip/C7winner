import { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import AdminPinGate from "@/components/admin/AdminPinGate";
import AdminSidebar from "@/components/admin/AdminSidebar";
import AdminOverview from "@/components/admin/AdminOverview";
import AdminUsers from "@/components/admin/AdminUsers";
import AdminGameRounds from "@/components/admin/AdminGameRounds";
import AdminActivity from "@/components/admin/AdminActivity";
import AdminSettings from "@/components/admin/AdminSettings";
import AdminBlog from "@/components/admin/AdminBlog";
import AdminSecurity from "@/components/admin/AdminSecurity";
import AdminAnalytics from "@/components/admin/AdminAnalytics";
import AdminPromotions from "@/components/admin/AdminPromotions";
import AdminGeo from "@/components/admin/AdminGeo";
import AdminTreasuryTab from "@/components/casino/AdminTreasuryTab";
import AdminNotifications from "@/components/admin/AdminNotifications";
import AdminWithdrawalsQueue from "@/components/admin/AdminWithdrawalsQueue";
import AdminSetupWizard from "@/components/admin/AdminSetupWizard";
import AdminRegistrationsFeed from "@/components/admin/AdminRegistrationsFeed";
import AdminOnboardingTab from "@/components/admin/AdminOnboardingTab";
import AdminHealthCheck from "@/components/admin/AdminHealthCheck";
import AdminAudit from "@/components/admin/AdminAudit";
import AdminPerformance from "@/components/admin/AdminPerformance";
import AdminIntegrity from "@/components/admin/AdminIntegrity";
import AdminContainment from "@/components/admin/AdminContainment";
import AdminTelegramChannels from "@/components/admin/AdminTelegramChannels";
import { LogOut, Menu } from "lucide-react";

export type AdminTab = "overview" | "users" | "registrations" | "onboarding" | "rounds" | "activity" | "treasury" | "withdrawals" | "blog" | "notifications" | "security" | "analytics" | "promotions" | "geo" | "settings" | "health" | "audit" | "performance" | "integrity" | "containment" | "telegram";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function Admin() {
  const location = useLocation();
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  const [tab, setTab] = useState<AdminTab>(
    location.pathname.endsWith("/treasury") ? "treasury" : "overview"
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    if (location.pathname.endsWith("/treasury")) setTab("treasury");
  }, [location.pathname]);

  // SECURITY: validate the stored PIN session token against the server.
  useEffect(() => {
    const stored = sessionStorage.getItem("dtx_admin_auth");
    if (!stored || !UUID_RE.test(stored)) { setChecking(false); return; }
    (supabase.rpc as any)("validate_admin_pin_session", { p_token: stored })
      .then(({ data }: { data: boolean | null }) => {
        if (data === true) setAuthenticated(true);
        else sessionStorage.removeItem("dtx_admin_auth");
      })
      .finally(() => setChecking(false));
  }, []);

  const handleLogout = () => {
    sessionStorage.removeItem("dtx_admin_auth");
    setAuthenticated(false);
  };

  if (checking) return null;
  if (!authenticated) {
    return <AdminPinGate onSuccess={() => setAuthenticated(true)} />;
  }

  return (
    <div className="cinema-page flex min-h-screen" style={{ background: "#050510" }}>
      <AdminSetupWizard />
      <AdminSidebar activeTab={tab} onTabChange={setTab} open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 flex items-center justify-between px-4 md:px-6 border-b border-white/[0.06]" style={{ background: "#0a0a1a" }}>
          <div className="flex items-center gap-3">
            <button onClick={() => setSidebarOpen(true)} className="md:hidden text-white/40 hover:text-white/70 transition-colors">
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-sm font-bold text-white tracking-wide">
              DTX Casino <span className="casino-gold-text">Admin</span>
            </h1>
          </div>
          <button onClick={handleLogout} className="flex items-center gap-2 text-xs text-white/40 hover:text-white/70 transition-colors">
            <LogOut className="h-3.5 w-3.5" />
            Logout
          </button>
        </header>
        <main className="flex-1 overflow-y-auto p-4 md:p-6" style={{ background: "#050510" }}>
          {tab === "overview" && <AdminOverview />}
          {tab === "users" && <AdminUsers />}
          {tab === "registrations" && <AdminRegistrationsFeed />}
          {tab === "onboarding" && <AdminOnboardingTab />}
          {tab === "rounds" && <AdminGameRounds />}
          {tab === "activity" && <AdminActivity />}
          {tab === "treasury" && <AdminTreasuryTab />}
          {tab === "withdrawals" && <AdminWithdrawalsQueue />}
          {tab === "blog" && <AdminBlog />}
          {tab === "notifications" && <AdminNotifications />}
          {tab === "security" && <AdminSecurity />}
          {tab === "analytics" && <AdminAnalytics />}
          {tab === "promotions" && <AdminPromotions />}
          {tab === "geo" && <AdminGeo />}
          {tab === "settings" && <AdminSettings />}
          {tab === "health" && <AdminHealthCheck />}
          {tab === "audit" && <AdminAudit />}
          {tab === "performance" && <AdminPerformance />}
          {tab === "integrity" && <AdminIntegrity />}
          {tab === "containment" && <AdminContainment />}
          {tab === "telegram" && <AdminTelegramChannels />}
        </main>
      </div>
    </div>
  );
}
