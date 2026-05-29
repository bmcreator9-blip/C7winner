# DTX Restructure Audit — Milestone A

Read-only inventory. **Nothing is deleted in this milestone.** Use the
"Action" column to approve or reject each item before Milestone C
(cleanup) executes.

Legend
- **KEEP** — production feature, leave intact
- **MERGE** — consolidate into a sibling
- **REMOVE** — clutter / dead / placeholder
- **DECIDE** — needs your call

---

## 1. Routes (src/App.tsx)

| Route | Component | Purpose | Action |
|---|---|---|---|
| `/` → `/casino` | redirect | Landing | **DECIDE** — should default land on `/dtx` (new luxury shell) instead? |
| `/auth` → `/casino` | redirect | Legacy | **REMOVE** redirect; auth is handled inline |
| `/casino` | `Casino.tsx` | Old "Dreamx" lobby | **DECIDE** — duplicates `/dtx`; recommend keep `/dtx` only |
| `/dtx/welcome` | `DtxWelcome` | Onboarding | **KEEP** |
| `/dtx` | `DtxCasino` | New luxury lobby | **KEEP** (primary lobby) |
| `/dtx/{crash,mines,dice}` | dedicated pages | Game routes | **KEEP** |
| `/dtx/wallet` | `DtxWalletPage` | Wallet | **KEEP** |
| `/dtx/rewards` `/dtx/vip` `/dtx/trading` `/dtx/leaderboard` | dtx pages | User features | **KEEP** |
| `/casino/dashboard` | `CasinoDashboard.tsx` (707 LOC) | Deposit/withdraw/history | **MERGE** into `/dtx/wallet` (likely duplicate) |
| `/casino/leaderboard` | `Leaderboard` | Old leaderboard | **MERGE** into `/dtx/leaderboard` |
| `/casino/:gameId` | `CasinoGame` | Old game shell | **MERGE** into `/dtx/{game}` pages |
| `/blog`, `/blog/:slug` | Blog pages | Content | **KEEP** |
| `/admin/login` | `AdminLogin` | Admin entry | **KEEP** |
| `/admin` | `Admin.tsx` (11 tabs) | Main admin panel | **KEEP** — restructure in Milestone B |
| `/admin/live` | `AdminLive` | Realtime control center | **KEEP** |
| `/admin/casino` | `AdminCasino.tsx` (1038 LOC, 6 tabs) | Casino-specific admin | **MERGE** — overlaps with `/admin` (overview, withdrawals, jackpots, settings, treasury all duplicated). Move treasury into `/admin` Finance section, delete this route. |
| `/quick/privacy-policy`, `/quick/terms` | legal | Legal | **KEEP** (rename to `/legal/*` for cleanliness — optional) |

---

## 2. Admin components (`src/components/admin/`)

Current flat list (11 tabs in `AdminSidebar`):

| Component | Maps to new section | Action |
|---|---|---|
| `AdminOverview` | Operations → Live Overview | **KEEP** |
| `AdminUsers` | Users → User Management | **KEEP** |
| `AdminGameRounds` | Casino Control → Live Bets / Game RTP | **KEEP** |
| `AdminTransactions` | Finance → Transaction Explorer | **KEEP** |
| `AdminFinancial` | Finance → Withdrawals + Pending Approvals | **KEEP** (already secured via `invokeAdminCasino`) |
| `AdminBlog` | Content & Support → Blog Manager | **KEEP** |
| `AdminSecurity` | Security → Audit Logs / Sessions | **KEEP** |
| `AdminAnalytics` | Operations → Traffic Analytics | **KEEP** |
| `AdminPromotions` | Casino Control → Promo Campaigns | **KEEP** |
| `AdminGeo` | Platform Settings → System Config | **KEEP** |
| `AdminSettings` | Platform Settings → Feature Toggles | **KEEP** |
| `AdminPinGate` | (gate) | **KEEP** |
| `AdminSidebar` | (chrome) | **REWRITE** — group into 8 sections in Milestone B |
| `live/*` (9 files) | Operations → Realtime panels | **KEEP** |
| `AdminTreasuryTab` (in `casino/`) | Finance → Treasury | **MOVE** to `admin/finance/` |

### Sections missing today (planned in Milestone B as nav placeholders only — no new backend)
- Operations → System Health, Active Sessions (read from existing `admin_pin_sessions`, supabase health)
- Users → VIP Users, Flagged Users, KYC Queue (read existing `profiles` filters)
- Casino Control → Fairness Monitor (read existing `fair_seeds`), Bonus/Cashback (already in Promotions)
- Trading → Open Positions, Liquidations, TP/SL (read existing `trading_positions`)
- Security → PIN Sessions, Failed Attempts (read existing `audit_logs`)
- Content & Support → Tickets, Notifications, Banners (Notifications added in Milestone E)
- Platform Settings → API Health, Edge Functions, Env Status (read-only views)

These will be **new views over existing tables**, no new RLS / no new RPCs unless explicitly approved.

---

## 3. User-facing casino components (`src/components/casino/`)

### Confirmed in use (KEEP)
`CasinoLayout`, `CasinoSidebar`, `CasinoStatsBar`, `CasinoSearchBar`, `CasinoWallet`, `CasinoHero`, `AllGamesGrid`, `AutoBetPanel`, `BetHistory`, `JackpotTicker`, `JackpotCelebrationProvider`, `LiveSupportWidget`, `EthDepositDialog`, `DemoGameLauncher`, `PhoneLoginModal`, `PinSetup`, `WalletButton`, all 9 game components (`Crash/Mines/Plinko/Dice/Coinflip/Limbo/Wheel/Keno/Hilo`), `Dreamx*` (Header, HeroBanner, CategoryTabs, GameGrid, LiveBets, WinsTicker, DepositModal), `AdminTreasuryTab`.

### Dead / unreferenced (only their own file shows in usage scan) — **REMOVE candidates**
- `MobileAppPromo.tsx`
- `TestimonialsSection.tsx`
- `StakeHeroBanner.tsx`
- `TrendingGamesCarousel.tsx`
- `RecentWinsFeed.tsx`
- `WinnersFeed.tsx`
- `LiveStatsBanner.tsx`
- `JackpotWinBanner.tsx`
- `VIPSection.tsx`
- `SparkleParticles.tsx`
- `ConfettiExplosion.tsx`
- `JackpotWinnersFeed.tsx`
- `CompactWinsTicker.tsx`
- `MobileBottomNav.tsx` (replaced by `DtxNavbar` mobile mode)

> Each of these has zero importers in `src/`. Recommended **REMOVE** in Milestone C unless you flag any to keep.

### Likely duplicates (3 wins/activity tickers + 1 jackpot ticker)
- Tickers used today: `DreamxWinsTicker` (in `/casino`), `DreamxLiveBets` (in `/casino`), `JackpotTicker` (in `/casino`), and `DtxLiveBets` (in `/dtx`).
- Recommendation: keep `JackpotTicker` (jackpots), keep `DtxLiveBets` (canonical bets feed), retire `DreamxWinsTicker` + `DreamxLiveBets` once `/casino` is merged into `/dtx`.

---

## 4. DTX shell components (`src/components/dtx/`)

All in active use, **KEEP**: `DtxShell`, `DtxNavbar`, `DtxSidebar`, `DtxHero`, `DtxBetPanel`, `DtxBetHistory`, `DtxLiveBets`, `DtxConnectionPill`, `DtxUaeClock`, `themes.ts`.

---

## 5. Admin ↔ User parallel-flow gaps (input for Milestone E)

| Admin action | User-side reflection today | Gap |
|---|---|---|
| Approve/reject withdrawal | Toast on `crypto_withdrawals` realtime | ✅ partial — verify channel attached on `/dtx/wallet` |
| Send notification | **none** | ❌ — needs new `notifications` table + popup |
| Flag/restrict account | Profile read on login only | ❌ — needs realtime listen on `profiles.account_status` + UI lock |
| Update jackpot | `jackpots` realtime ticker | ✅ |
| Launch promo | Static fetch | ❌ — add realtime channel on `promotions` |
| Add event/announcement | **none** | ❌ — covered by notifications system |
| Maintenance mode | Polled via `get_public_casino_config` | ⚠️ — switch to realtime on `admin_casino_config` |

Milestone E will close the ❌ rows with one additive `notifications` table + RLS, and three new realtime subscriptions. No destructive changes.

---

## 6. Performance / hygiene candidates (Milestone F)

- `AdminCasino.tsx` is 1038 LOC — split when merged into `/admin` Finance section
- `CasinoDashboard.tsx` is 707 LOC — collapse when merged into `/dtx/wallet`
- Route-level `React.lazy` for: `Admin`, `AdminLive`, `AdminCasino`, `Blog`, `BlogPost`, all `/dtx/*` game pages
- Several casino game components (`PlinkoGame`, `WheelGame`, `KenoGame`) loaded eagerly in `CasinoGame.tsx` — code-split per game route
- Dedupe Supabase channels: `useAdminLive` and `JackpotCelebrationProvider` may both subscribe to `casino_bets` — consolidate into a shared hook

---

## 7. What is explicitly NOT touched in this whole restructure

- Edge Functions (`place-bet`, `admin-casino`, `process-swap`, `process-withdrawal`, `check-tpsl`, `execute-trade`, `verify-admin-pin`, `verify-two-factor-pin`, `generate-platform-wallet`)
- All RLS policies, SECURITY DEFINER RPCs, audit logs, fair-seed flow
- `src/integrations/supabase/{client,types}.ts`, `.env`, `supabase/config.toml` (project-level)
- Any finance/security/withdrawal/KYC/audit/wallet/trading business logic

---

## Decisions needed from you before Milestone B/C run

1. **Lobby**: keep both `/casino` and `/dtx`, or retire `/casino` and make `/dtx` the only lobby? (recommend retire `/casino`)
2. **Wallet**: merge `/casino/dashboard` into `/dtx/wallet`? (recommend yes)
3. **Admin Casino**: fold `/admin/casino` into `/admin` (Finance + Casino Control sections)? (recommend yes)
4. **Dead components list (section 3)**: approve removal of all 14, or call out exceptions?
5. **Notifications table** (Milestone E): OK to add `public.notifications` with user-scoped RLS?

Reply with answers (e.g. "1 yes, 2 yes, 3 yes, 4 keep ConfettiExplosion, 5 yes") and I'll proceed straight to Milestone B + C.
