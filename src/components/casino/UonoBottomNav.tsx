import { useLocation, useNavigate } from "react-router-dom";
import { tap } from "@/lib/tap";

/**
 * UONO bottom nav — Phase 2 spec.
 * Orange #3dd9a6 active, 5 tabs: Home / Games / Wallet / Bonus / Profile.
 */
const C = {
  bg:      "rgba(10,5,20,0.95)",
  orange:  "#3dd9a6",
  gold:    "#ffcc00",
  inactive:"#ffffff33",
};

// Non-game routes under /dtx — anything else under /dtx/* is treated as a game sub-page.
const NON_GAME_PREFIXES = [
  "/dtx/games", "/dtx/wallet", "/dtx/deposit", "/dtx/withdraw",
  "/dtx/wheel", "/dtx/refer", "/dtx/settings", "/dtx/promotions",
  "/dtx/vip", "/dtx/kyc", "/dtx/chat", "/dtx/notifications",
  "/dtx/leaderboard", "/dtx/events", "/dtx/rewards", "/dtx/sports",
  "/dtx/provably-fair", "/dtx/responsible-gaming", "/dtx/onboarding",
];
const isGameSubpage = (p: string) =>
  p.startsWith("/dtx/") && p !== "/dtx/" && !NON_GAME_PREFIXES.some((pre) => p === pre || p.startsWith(pre + "/"));

const NAV = [
  { id: "home",    icon: "🏠", label: "Home",    route: "/dtx",             match: (p: string) => p === "/dtx" || p === "/dtx/" },
  { id: "games",   icon: "🎮", label: "Games",   route: "/dtx/games",       match: (p: string) => p.startsWith("/dtx/games") || isGameSubpage(p) },
  { id: "wallet",  icon: "💰", label: "Wallet",  route: "/dtx/wallet",      match: (p: string) => p.startsWith("/dtx/wallet") || p.startsWith("/dtx/deposit") || p.startsWith("/dtx/withdraw") },
  { id: "bonus",   icon: "🎁", label: "Bonus",   route: "/dtx/promotions",  match: (p: string) => p.startsWith("/dtx/promotions") || p.startsWith("/dtx/refer") },
  { id: "profile", icon: "👤", label: "Profile", route: "/dtx/settings",    match: (p: string) => p.startsWith("/dtx/settings") || p.startsWith("/dtx/vip") },
];

export default function UonoBottomNav() {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  return (
    <div
      style={{
        position: "fixed", bottom: 0, left: "50%", transform: "translateX(-50%)",
        width: "100%", maxWidth: 430,
        background: C.bg,
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        borderTop: `1px solid rgba(255,107,53,0.15)`,
        display: "flex", height: 62, zIndex: 100,
        paddingBottom: "env(safe-area-inset-bottom, 0px)",
      }}
    >
      {NAV.map(n => {
        const act = n.match(pathname);
        return (
          <button
            key={n.id}
            onClick={() => { tap.light(); navigate(n.route); }}
            style={{
              flex: 1, background: "none", border: "none",
              display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
              gap: 3, cursor: "pointer",
              color: act ? C.orange : C.inactive,
              position: "relative", fontFamily: "inherit", padding: "0 2px",
              transition: "color 180ms ease",
            }}
          >
            {act && (
              <div style={{
                position: "absolute", top: 0, left: "25%", right: "25%", height: 2,
                borderRadius: 2,
                background: `linear-gradient(90deg, ${C.orange}, ${C.gold})`,
                boxShadow: `0 0 10px ${C.orange}`,
              }} />
            )}
            <span style={{
              fontSize: 20,
              filter: act ? `drop-shadow(0 0 8px ${C.orange}aa)` : "none",
              transform: act ? "translateY(-1px) scale(1.05)" : "none",
              transition: "transform 180ms cubic-bezier(0.2,0.9,0.2,1)",
            }}>{n.icon}</span>
            <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: 0.4 }}>{n.label}</span>
          </button>
        );
      })}
    </div>
  );
}
