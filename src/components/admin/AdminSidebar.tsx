import {
  BarChart3, Users, Gamepad2, ArrowLeftRight, Settings, Shield, X,
  FileText, ShieldAlert, LineChart, Gift, Globe, Radio,
  Activity, Building2, Bell, Wallet, UserPlus, ListChecks, Gauge, Send,
} from "lucide-react";
import { Link } from "react-router-dom";
import type { AdminTab } from "@/pages/Admin";
import { useIsMobile } from "@/hooks/use-mobile";

type SectionItem = { id: AdminTab; label: string; icon: any };
type Section = { label: string; items: SectionItem[] };

// Eight grouped sections — uses existing AdminTab IDs so no breaking changes.
const SECTIONS: Section[] = [
  {
    label: "Operations",
    items: [
      { id: "overview", label: "Live Overview", icon: BarChart3 },
      { id: "analytics", label: "Traffic & Analytics", icon: LineChart },
      { id: "rounds", label: "Game Monitoring", icon: Gamepad2 },
    ],
  },
  {
    label: "Users",
    items: [
      { id: "users", label: "User Management", icon: Users },
      { id: "registrations", label: "New Registrations", icon: UserPlus },
      { id: "onboarding", label: "Onboarding Status", icon: ListChecks },
    ],
  },
  {
    label: "Finance",
    items: [
      { id: "activity", label: "Activity Log", icon: ArrowLeftRight },
      { id: "withdrawals", label: "Withdrawals Queue", icon: Wallet },
      { id: "treasury", label: "Treasury & Wallets", icon: Building2 },
    ],
  },
  {
    label: "Casino Control",
    items: [
      { id: "promotions", label: "Promotions & Bonuses", icon: Gift },
    ],
  },
  {
    label: "Security",
    items: [
      { id: "security", label: "Audit & Sessions", icon: ShieldAlert },
      { id: "audit", label: "Audit & Fees", icon: ShieldAlert },
      { id: "integrity", label: "Financial Integrity", icon: ShieldAlert },
      { id: "containment", label: "Containment & Healing", icon: ShieldAlert },
      { id: "telegram", label: "Telegram Channels", icon: Send },
    ],
  },
  {
    label: "Content & Support",
    items: [
      { id: "blog", label: "Blog Manager", icon: FileText },
      { id: "notifications", label: "Notifications", icon: Bell },
    ],
  },
  {
    label: "Platform Settings",
    items: [
      { id: "geo", label: "Geo Settings", icon: Globe },
      { id: "settings", label: "System Config", icon: Settings },
      { id: "health", label: "Edge Health", icon: Activity },
      { id: "performance", label: "Performance", icon: Gauge },
    ],
  },
];

interface AdminSidebarProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  open?: boolean;
  onClose?: () => void;
}

export default function AdminSidebar({ activeTab, onTabChange, open, onClose }: AdminSidebarProps) {
  const isMobile = useIsMobile();

  const handleNavClick = (tab: AdminTab) => {
    onTabChange(tab);
    if (isMobile && onClose) onClose();
  };

  const sidebarContent = (
    <aside
      className="w-60 md:w-64 flex-shrink-0 border-r border-white/[0.06] flex flex-col h-full overflow-y-auto"
      style={{ background: "#0a0a1a" }}
    >
      {/* Logo */}
      <div className="h-14 sticky top-0 z-10 flex items-center justify-between px-5 border-b border-white/[0.06] backdrop-blur" style={{ background: "rgba(10,10,26,0.92)" }}>
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg casino-gold-gradient flex items-center justify-center">
            <Shield className="h-4 w-4 text-black" />
          </div>
          <div className="leading-none">
            <div className="text-sm font-bold text-white">DTX Admin</div>
            <div className="text-[9px] uppercase tracking-widest text-white/30 mt-0.5">Operations Center</div>
          </div>
        </div>
        {isMobile && (
          <button onClick={onClose} className="text-white/40 hover:text-white/70 transition-colors">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Live Control Center quick link (Live Operations) */}
      <div className="px-3 pt-3">
        <Link
          to="/admin/live"
          className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30 transition-all"
        >
          <Radio className="h-3.5 w-3.5" />
          <span>Live Control Center</span>
          <span className="ml-auto inline-flex items-center gap-1 text-[9px] uppercase tracking-widest text-emerald-300/80">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Realtime
          </span>
        </Link>
        <Link
          to="/admin/health"
          className="mt-2 flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 ring-1 ring-rose-400/30 transition-all"
        >
          <Activity className="h-3.5 w-3.5" />
          <span>Health Agent</span>
          <span className="ml-auto inline-flex items-center gap-1 text-[9px] uppercase tracking-widest text-rose-300/80">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-400 animate-pulse" />
            Diagnostics
          </span>
        </Link>
        <Link
          to="/admin/settings"
          className="mt-2 flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/30 transition-all"
        >
          <ListChecks className="h-3.5 w-3.5" />
          <span>Onboarding Checklist</span>
          <span className="ml-auto inline-flex items-center gap-1 text-[9px] uppercase tracking-widest text-amber-300/80">
            Setup
          </span>
        </Link>
      </div>

      {/* Grouped sections */}
      <nav className="flex-1 py-4 px-3 space-y-5">
        {SECTIONS.map((section) => (
          <div key={section.label}>
            <div className="px-2 pb-1.5 text-[9px] font-bold uppercase tracking-[0.18em] text-white/30">
              {section.label}
            </div>
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const active = activeTab === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-all ${
                      active
                        ? "text-black casino-gold-gradient shadow-md"
                        : "text-white/50 hover:text-white hover:bg-white/[0.04]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 flex-shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="px-5 py-4 border-t border-white/[0.06]">
        <p className="text-[9px] text-white/20 uppercase tracking-widest">DTX Casino · v8 · Production</p>
      </div>
    </aside>
  );

  if (!isMobile) return sidebarContent;

  return (
    <>
      <div
        className={`fixed inset-0 z-50 bg-black/60 transition-opacity duration-300 ${
          open ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
        onClick={onClose}
      />
      <div
        className={`fixed inset-y-0 left-0 z-50 transition-transform duration-300 ease-in-out ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {sidebarContent}
      </div>
    </>
  );
}
