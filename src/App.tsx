import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from "react-router-dom";
import { Suspense, useEffect } from "react";
import { lazyWithRetry as lazy } from "./lib/lazyWithRetry";
import AuthGuard from "./components/AuthGuard";
import DtxAuthShell from "./components/DtxAuthShell";
import AdminGuard from "./components/AdminGuard";
import { useSupabaseHealth } from "./hooks/useSupabaseHealth";
import { AlertTriangle } from "lucide-react";
import { CurrencyProvider } from "@/components/dtx/festive/currency";
import FpsBadge from "@/components/dev/FpsBadge";
import { UonoThemeSync } from "@/components/casino/UonoThemeSwitcher";
import RefCapture from "@/components/dtx/RefCapture";
import WelcomeTour from "@/components/dtx/WelcomeTour";
import ConnectionBanner from "@/components/ConnectionBanner";
import useAndroidBackButton from "@/hooks/useAndroidBackButton";
import { supabase } from "@/integrations/supabase/client";
import { getPostAuthRoute } from "@/lib/postAuthRoute";
import { toast } from "@/components/ui/use-toast";
import { SpeedInsights } from "@vercel/speed-insights/react";

const DtxCasino = lazy(() => import("./pages/DtxCasino"));
const DtxLanding = lazy(() => import("./pages/DtxLanding"));
const DtxLogin = lazy(() => import("./pages/DtxLogin"));
const DtxGamePage = lazy(() => import("./pages/dtx/DtxGamePage"));
const C7CardsPage = lazy(() => import("./pages/dtx/games/C7CardsPage"));
const DtxProvablyFairPage = lazy(() => import("./pages/dtx/DtxProvablyFairPage"));
const DtxOnboardingPage = lazy(() => import("./pages/dtx/DtxOnboardingPage"));
const DtxDepositPage = lazy(() => import("./pages/dtx/DtxDepositPage"));
const DtxCheckoutPage = lazy(() => import("./pages/dtx/DtxCheckoutPage"));
const DtxCoinPacksPage = lazy(() => import("./pages/dtx/DtxCoinPacksPage"));
const DtxDepositReturn = lazy(() => import("./pages/dtx/DtxDepositReturn"));
const DtxReferPage = lazy(() => import("./pages/dtx/DtxReferPage"));
const DtxEventsPage = lazy(() => import("./pages/dtx/DtxEventsPage"));
const DtxWithdrawPage = lazy(() => import("./pages/dtx/DtxWithdrawPage"));
const DtxGamesPage = lazy(() => import("./pages/dtx/DtxGamesPage"));
const DtxWalletPage = lazy(() => import("./pages/dtx/DtxWalletPage"));
const DtxVipPage = lazy(() => import("./pages/dtx/DtxVipPage"));
const DtxLeaderboardPage = lazy(() => import("./pages/dtx/DtxLeaderboardPage"));
const DtxSportsPage = lazy(() => import("./pages/dtx/DtxSportsPage"));
const NotFound = lazy(() => import("./pages/NotFound"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
const Terms = lazy(() => import("./pages/Terms"));
const Admin = lazy(() => import("./pages/Admin"));
const AdminLive = lazy(() => import("./pages/AdminLive"));
const AdminHealth = lazy(() => import("./pages/AdminHealth"));
const AdminLogin = lazy(() => import("./pages/AdminLogin"));
const AdminResetPassword = lazy(() => import("./pages/AdminResetPassword"));
const AdminPayments = lazy(() => import("./pages/AdminPayments"));
const AdminWithdrawals = lazy(() => import("./pages/AdminWithdrawals"));
const AdminUsersPage = lazy(() => import("./pages/AdminUsersPage"));
const AdminBonusesPage = lazy(() => import("./pages/AdminBonusesPage"));
const AdminAuditPage = lazy(() => import("./pages/AdminAuditPage"));
const AdminSettings = lazy(() => import("./pages/AdminSettings"));
const DtxPromotionsPage = lazy(() => import("./pages/dtx/DtxPromotionsPage"));
const DtxChatPage = lazy(() => import("./pages/dtx/DtxChatPage"));
const DtxAiPage = lazy(() => import("./pages/dtx/DtxAiPage"));
const DtxAiDashboardPage = lazy(() => import("./pages/dtx/DtxAiDashboardPage"));
const DtxNotificationsPage = lazy(() => import("./pages/dtx/DtxNotificationsPage"));
const DtxResponsibleGamingPage = lazy(() => import("./pages/dtx/DtxResponsibleGamingPage"));
const DtxKycPage = lazy(() => import("./pages/dtx/DtxKycPage"));
const DtxSettingsPage = lazy(() => import("./pages/dtx/DtxSettingsPage"));
const DtxWheelPage = lazy(() => import("./pages/dtx/DtxWheelPage"));
const DtxTasksPage = lazy(() => import("./pages/dtx/DtxTasksPage"));
const Blog = lazy(() => import("./pages/Blog"));
const BlogPost = lazy(() => import("./pages/BlogPost"));

const queryClient = new QueryClient();

function HealthBanner() {
  const { status, errorMsg } = useSupabaseHealth();
  if (status !== "error") return null;
  return (
    <div className="bg-red-500/90 text-white px-4 py-2 text-center text-sm flex items-center justify-center gap-2 z-50 relative">
      <AlertTriangle className="h-4 w-4" />
      <span>Backend connection error: {errorMsg}</span>
    </div>
  );
}

function RouteFallback() {
  return (
    <div
      style={{
        background: "#04100B",
        height: "100vh",
      }}
    />
  );
}

function AppShell() {
  useAndroidBackButton();
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === "SIGNED_IN" && session) {
        // Only auto-route when landing on public/auth pages or carrying an auth hash.
        const onAuthPage = ["/", "/login", "/admin/login"].includes(location.pathname);
        const hasAuthHash = typeof window !== "undefined" && /access_token=|refresh_token=/.test(window.location.hash);
        if (onAuthPage || hasAuthHash) {
          // Strip auth hash so a refresh doesn't re-trigger
          if (hasAuthHash) {
            try { window.history.replaceState(null, "", window.location.pathname + window.location.search); } catch { /* noop */ }
          }
          const route = await getPostAuthRoute();
          toast({ title: "Signed in", description: "Redirecting…" });
          navigate(route, { replace: true });
        }
      }
    });
    return () => subscription.unsubscribe();
  }, [navigate, location.pathname]);
  return null;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <CurrencyProvider>
      <UonoThemeSync />
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <div className="app-bg" aria-hidden />
          <AppShell />
          <RefCapture />
          <WelcomeTour />
          <FpsBadge />
          <HealthBanner />
          <ConnectionBanner />
          <Suspense fallback={<RouteFallback />}>
          <Routes>
            {/* Public */}
            <Route path="/" element={<DtxLanding />} />
            <Route path="/login" element={<DtxLogin />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/:slug" element={<BlogPost />} />
            <Route path="/quick/terms" element={<Terms />} />
            <Route path="/quick/privacy-policy" element={<PrivacyPolicy />} />

            {/* User (AuthGuard) */}
            <Route path="/dtx" element={<AuthGuard><DtxCasino /></AuthGuard>} />
            <Route path="/dtx/onboarding" element={<AuthGuard><DtxOnboardingPage /></AuthGuard>} />
            <Route path="/dtx/games" element={<AuthGuard><DtxGamesPage /></AuthGuard>} />
            <Route path="/dtx/wheel" element={<DtxAuthShell><DtxWheelPage /></DtxAuthShell>} />
            <Route path="/dtx/deposit" element={<DtxAuthShell><DtxDepositPage /></DtxAuthShell>} />
            <Route path="/dtx/coin-packs" element={<DtxAuthShell><DtxCoinPacksPage /></DtxAuthShell>} />
            <Route path="/dtx/checkout" element={<DtxCheckoutPage />} />
            <Route path="/dtx/deposit/return" element={<DtxAuthShell><DtxDepositReturn /></DtxAuthShell>} />
            <Route path="/dtx/withdraw" element={<DtxAuthShell><DtxWithdrawPage /></DtxAuthShell>} />
            <Route path="/dtx/wallet" element={<DtxAuthShell><DtxWalletPage /></DtxAuthShell>} />
            <Route path="/dtx/chat" element={<DtxAuthShell><DtxChatPage /></DtxAuthShell>} />
            <Route path="/dtx/ai" element={<DtxAuthShell><DtxAiPage /></DtxAuthShell>} />
            <Route path="/dtx/ai-dashboard" element={<DtxAuthShell><DtxAiDashboardPage /></DtxAuthShell>} />
            <Route path="/dtx/notifications" element={<DtxAuthShell><DtxNotificationsPage /></DtxAuthShell>} />
            <Route path="/dtx/promotions" element={<DtxAuthShell><DtxPromotionsPage /></DtxAuthShell>} />
            <Route path="/dtx/vip" element={<DtxAuthShell><DtxVipPage /></DtxAuthShell>} />
            <Route path="/dtx/sports" element={<DtxAuthShell><DtxSportsPage /></DtxAuthShell>} />
            <Route path="/dtx/kyc" element={<DtxAuthShell><DtxKycPage /></DtxAuthShell>} />
            <Route path="/dtx/settings" element={<DtxAuthShell><DtxSettingsPage /></DtxAuthShell>} />
            {/* No dedicated notification-settings page — surface inside notifications */}
            <Route path="/dtx/settings/notifications" element={<Navigate to="/dtx/notifications" replace />} />
            <Route path="/dtx/responsible-gaming" element={<DtxAuthShell><DtxResponsibleGamingPage /></DtxAuthShell>} />
            <Route path="/dtx/refer" element={<DtxAuthShell><DtxReferPage /></DtxAuthShell>} />
            <Route path="/dtx/events" element={<DtxAuthShell><DtxEventsPage /></DtxAuthShell>} />
            <Route path="/dtx/leaderboard" element={<DtxAuthShell><DtxLeaderboardPage /></DtxAuthShell>} />
            <Route path="/dtx/tasks" element={<DtxAuthShell><DtxTasksPage /></DtxAuthShell>} />
            <Route path="/dtx/provably-fair" element={<DtxAuthShell><DtxProvablyFairPage /></DtxAuthShell>} />
            {/* No standalone profile page — settings is the profile hub */}
            <Route path="/dtx/profile" element={<Navigate to="/dtx/settings" replace />} />
            {/* Dynamic game engine — keep LAST among /dtx/* so static routes win.
                Game pages render their own full-screen shell + bottom nav. */}
            <Route path="/dtx/c7cards" element={<DtxAuthShell><C7CardsPage /></DtxAuthShell>} />
            <Route path="/dtx/:gameId" element={<AuthGuard><DtxGamePage /></AuthGuard>} />

            {/* Admin (AdminGuard) */}
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin/reset-password" element={<AdminResetPassword />} />
            <Route path="/admin" element={<AdminGuard><Admin /></AdminGuard>} />
            <Route path="/admin/treasury" element={<AdminGuard><Admin /></AdminGuard>} />
            <Route path="/admin/live" element={<AdminGuard><AdminLive /></AdminGuard>} />
            <Route path="/admin/health" element={<AdminGuard><AdminHealth /></AdminGuard>} />
            <Route path="/admin/payments" element={<AdminGuard><AdminPayments /></AdminGuard>} />
            <Route path="/admin/withdrawals" element={<AdminGuard><AdminWithdrawals /></AdminGuard>} />
            <Route path="/admin/users" element={<AdminGuard><AdminUsersPage /></AdminGuard>} />
            <Route path="/admin/bonuses" element={<AdminGuard><AdminBonusesPage /></AdminGuard>} />
            <Route path="/admin/audit" element={<AdminGuard><AdminAuditPage /></AdminGuard>} />
            <Route path="/admin/settings" element={<AdminGuard><AdminSettings /></AdminGuard>} />
            {/* No separate casino-config page — managed inside Admin dashboard */}
            <Route path="/admin/casino" element={<Navigate to="/admin" replace />} />

            {/* Legacy redirects */}
            <Route path="/crash" element={<Navigate to="/dtx/crash" replace />} />
            <Route path="/dice" element={<Navigate to="/dtx/dice" replace />} />
            <Route path="/plinko" element={<Navigate to="/dtx/plinko" replace />} />
            <Route path="/mines" element={<Navigate to="/dtx/mines" replace />} />
            <Route path="/casino" element={<Navigate to="/dtx" replace />} />
            <Route path="/wallet" element={<Navigate to="/dtx/wallet" replace />} />
            <Route path="/wallet/*" element={<Navigate to="/dtx/wallet" replace />} />

            {/* 404 */}
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </CurrencyProvider>
    <SpeedInsights />
  </QueryClientProvider>
);

export default App;
