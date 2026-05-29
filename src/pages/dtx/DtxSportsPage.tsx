import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Trophy, Loader2, Info, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Fixture {
  id: string;
  sport: string;
  league: string;
  home_team: string;
  away_team: string;
  start_time: string;
  home_odds: number | null;
  draw_odds: number | null;
  away_odds: number | null;
}

type Selection = "home" | "draw" | "away";

interface BetSlip {
  fixture: Fixture;
  selection: Selection;
  odds: number;
}

const LEAGUES = ["All", "IPL", "Premier League", "La Liga", "Champions League", "NBA"];

interface MyBet {
  id: string;
  game_type: string;
  bet_amount: number;
  payout: number | null;
  is_win: boolean | null;
  created_at: string;
  result: any;
}

export default function DtxSportsPage() {
  const [tab, setTab] = useState<"sports" | "mybets">("sports");
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [loading, setLoading] = useState(true);
  const [league, setLeague] = useState("All");
  const [slip, setSlip] = useState<BetSlip | null>(null);
  const [stake, setStake] = useState("");
  const [placing, setPlacing] = useState(false);
  const [myBets, setMyBets] = useState<MyBet[]>([]);
  const [betsLoading, setBetsLoading] = useState(false);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from("sports_fixtures")
        .select("id,sport,league,home_team,away_team,start_time,home_odds,draw_odds,away_odds,status")
        .in("status", ["scheduled", "upcoming", "live"])
        .order("start_time", { ascending: true })
        .limit(50);
      if (error) toast.error(error.message);
      setFixtures((data ?? []) as Fixture[]);
      setLoading(false);
    })();
  }, []);

  useEffect(() => {
    if (tab !== "mybets") return;
    setBetsLoading(true);
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setMyBets([]); setBetsLoading(false); return; }
      const { data, error } = await supabase
        .from("casino_bets")
        .select("id,game_type,bet_amount,payout,is_win,created_at,result")
        .eq("user_id", user.id)
        .eq("game_type", "sports")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) toast.error(error.message);
      setMyBets((data ?? []) as MyBet[]);
      setBetsLoading(false);
    })();
  }, [tab]);

  const filtered = useMemo(
    () => (league === "All" ? fixtures : fixtures.filter((f) => f.league === league)),
    [fixtures, league]
  );

  const potential = useMemo(() => {
    const n = parseFloat(stake);
    if (!slip || !Number.isFinite(n) || n <= 0) return 0;
    return n * slip.odds;
  }, [slip, stake]);

  const place = async () => {
    if (!slip) return;
    const n = parseFloat(stake);
    if (!Number.isFinite(n) || n <= 0) { toast.error("Enter a valid stake"); return; }
    setPlacing(true);
    const { error } = await supabase.rpc("place_sports_bet", {
      p_fixture_id: slip.fixture.id,
      p_selection: slip.selection,
      p_stake: n,
    });
    setPlacing(false);
    if (error) { toast.error(error.message); return; }
    toast.success(`Bet placed · potential $${potential.toFixed(2)}`);
    setSlip(null);
    setStake("");
  };

  return (
    <div className="min-h-screen bg-black text-dtx-text pb-40">
      <header className="sticky top-0 z-20 bg-black/90 backdrop-blur border-b border-dtx-border/60">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
          <Link to="/dtx" className="p-2 -ml-2 hover:bg-white/5 rounded-md">
            <ArrowLeft className="h-4 w-4 text-dtx-muted" />
          </Link>
          <div className="flex-1">
            <h1 className="font-display text-lg font-bold leading-none flex items-center gap-2">
              <Trophy className="h-4 w-4 text-emerald-400" /> Sports Betting
            </h1>
            <p className="text-[11px] text-dtx-muted mt-0.5">Pre-match markets · settlement may take up to 2h after match end</p>
          </div>
        </div>
        {/* Sports / My Bets tab switcher */}
        <div className="max-w-3xl mx-auto px-4 pb-2 flex gap-1.5">
          {(["sports", "mybets"] as const).map((id) => {
            const active = tab === id;
            const label = id === "sports" ? "Sports" : "My Bets";
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`px-4 py-1.5 rounded-full text-[12px] font-bold transition-colors ${
                  active
                    ? "bg-emerald-400/15 text-emerald-400 ring-1 ring-emerald-400/40"
                    : "bg-white/[0.03] text-dtx-muted hover:text-white"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {tab === "sports" && (
          <div className="max-w-3xl mx-auto px-4 pb-3 flex gap-1.5 overflow-x-auto scrollbar-none">
            {LEAGUES.map((l) => {
              const active = league === l;
              return (
                <button
                  key={l}
                  onClick={() => setLeague(l)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? "bg-emerald-400/15 text-emerald-400 ring-1 ring-emerald-400/40"
                      : "bg-white/[0.03] text-dtx-muted hover:text-white"
                  }`}
                >
                  {l}
                </button>
              );
            })}
          </div>
        )}
      </header>

      <main className="max-w-3xl mx-auto px-4 py-4 space-y-3">
        {tab === "sports" ? (
          <>
            <div className="rounded-xl p-3 bg-amber-500/10 ring-1 ring-amber-500/30 flex items-start gap-2">
              <Info className="h-4 w-4 text-amber-300 mt-0.5 flex-shrink-0" />
              <div className="text-[11px] text-amber-100/90">
                <strong>Beta:</strong> Sportsbook is in soft launch. Markets and lines are limited while we expand coverage.
              </div>
            </div>

            {loading ? (
              <div className="py-16 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-dtx-muted" /></div>
            ) : filtered.length === 0 ? (
              <div className="py-16 text-center text-dtx-muted text-sm">
                No upcoming matches in {league}.
                <div className="text-[11px] mt-2">Coming soon — more leagues and live betting.</div>
              </div>
            ) : (
              <ul className="space-y-2">
                {filtered.map((f) => (
                  <li key={f.id} className="rounded-xl bg-white/[0.02] ring-1 ring-dtx-border/60 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <div className="text-[10px] uppercase tracking-widest text-dtx-muted">
                        {f.league} · {f.sport}
                      </div>
                      <div className="text-[10px] font-mono text-dtx-muted">
                        {new Date(f.start_time).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </div>
                    </div>
                    <div className="text-sm font-bold mb-3 truncate">
                      {f.home_team} <span className="text-dtx-muted font-normal">vs</span> {f.away_team}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <OddButton
                        label={f.home_team.split(" ")[0]} sub="1" odds={f.home_odds}
                        active={slip?.fixture.id === f.id && slip.selection === "home"}
                        onClick={() => f.home_odds && setSlip({ fixture: f, selection: "home", odds: Number(f.home_odds) })}
                      />
                      <OddButton
                        label="Draw" sub="X" odds={f.draw_odds}
                        active={slip?.fixture.id === f.id && slip.selection === "draw"}
                        onClick={() => f.draw_odds && setSlip({ fixture: f, selection: "draw", odds: Number(f.draw_odds) })}
                      />
                      <OddButton
                        label={f.away_team.split(" ")[0]} sub="2" odds={f.away_odds}
                        active={slip?.fixture.id === f.id && slip.selection === "away"}
                        onClick={() => f.away_odds && setSlip({ fixture: f, selection: "away", odds: Number(f.away_odds) })}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          // ── MY BETS ──────────────────────────────────────────────────────
          betsLoading ? (
            <div className="py-16 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-dtx-muted" /></div>
          ) : myBets.length === 0 ? (
            <div className="py-16 text-center text-dtx-muted text-sm">
              You haven't placed any sports bets yet.
              <div className="mt-4">
                <button
                  onClick={() => setTab("sports")}
                  className="px-5 py-2 rounded-full bg-emerald-400/15 text-emerald-400 ring-1 ring-emerald-400/40 text-[12px] font-bold"
                >
                  Browse Sports →
                </button>
              </div>
            </div>
          ) : (
            <ul className="space-y-2">
              {myBets.map((b) => {
                const settled = b.is_win !== null;
                const won = b.is_win === true;
                return (
                  <li key={b.id} className="rounded-xl bg-white/[0.02] ring-1 ring-dtx-border/60 p-3">
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="text-[10px] uppercase tracking-widest text-dtx-muted">
                        {b.result?.league ?? "Sports"} · {b.result?.selection ?? "Bet"}
                      </div>
                      <div className="text-[10px] font-mono text-dtx-muted">
                        {new Date(b.created_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </div>
                    </div>
                    <div className="text-sm font-bold mb-2 truncate">
                      {b.result?.home_team && b.result?.away_team
                        ? <>{b.result.home_team} <span className="text-dtx-muted font-normal">vs</span> {b.result.away_team}</>
                        : "Sports bet"}
                    </div>
                    <div className="flex items-center justify-between text-[12px]">
                      <div>
                        <span className="text-dtx-muted">Stake </span>
                        <span className="font-mono font-bold">${Number(b.bet_amount).toFixed(2)}</span>
                      </div>
                      <div className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        !settled ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40"
                        : won ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                        : "bg-red-500/15 text-red-300 ring-1 ring-red-500/40"
                      }`}>
                        {!settled ? "PENDING" : won ? `+$${Number(b.payout ?? 0).toFixed(2)}` : "LOST"}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        )}
      </main>

      {tab === "sports" && slip && (
        <div className="fixed bottom-16 left-0 right-0 z-30 px-3 pb-3">
          <div className="max-w-3xl mx-auto rounded-2xl bg-black/95 backdrop-blur ring-1 ring-emerald-400/40 shadow-[0_-10px_30px_rgba(0,0,0,0.6)] p-4">
            <div className="flex items-start justify-between mb-3">
              <div>
                <div className="text-[10px] uppercase tracking-widest text-emerald-400">Bet Slip</div>
                <div className="text-sm font-bold mt-0.5">
                  {slip.selection === "home" ? slip.fixture.home_team : slip.selection === "away" ? slip.fixture.away_team : "Draw"}
                </div>
                <div className="text-[11px] text-dtx-muted truncate">
                  {slip.fixture.home_team} vs {slip.fixture.away_team}
                </div>
              </div>
              <div className="text-right">
                <button onClick={() => { setSlip(null); setStake(""); }} className="p-1 hover:bg-white/5 rounded">
                  <X className="h-4 w-4 text-dtx-muted" />
                </button>
                <div className="font-mono text-emerald-300 text-lg mt-1">@ {slip.odds.toFixed(2)}</div>
              </div>
            </div>
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-dtx-muted text-sm">$</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  placeholder="Stake"
                  value={stake}
                  onChange={(e) => setStake(e.target.value)}
                  className="w-full pl-7 pr-3 py-2.5 rounded-lg bg-white/5 ring-1 ring-white/10 text-sm font-mono outline-none focus:ring-emerald-400/50"
                />
              </div>
              <button
                onClick={place}
                disabled={placing || !stake}
                className="px-5 py-2.5 rounded-lg bg-emerald-500 text-black font-bold text-sm disabled:opacity-50 inline-flex items-center gap-2"
              >
                {placing && <Loader2 className="h-4 w-4 animate-spin" />}
                Place
              </button>
            </div>
            <div className="mt-2 flex justify-between text-[11px]">
              <span className="text-dtx-muted">Potential payout</span>
              <span className="font-mono text-emerald-300">${potential.toFixed(2)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function OddButton({
  label, sub, odds, active, onClick,
}: { label: string; sub: string; odds: number | null; active: boolean; onClick: () => void }) {
  const disabled = odds == null;
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`py-2.5 px-2 rounded-lg text-center transition-all ${
        disabled
          ? "bg-white/[0.02] ring-1 ring-white/5 text-dtx-muted/40 cursor-not-allowed"
          : active
          ? "bg-emerald-400/20 ring-1 ring-emerald-400 text-emerald-400"
          : "bg-white/[0.04] ring-1 ring-white/10 text-white hover:bg-white/[0.07]"
      }`}
    >
      <div className="text-[10px] uppercase tracking-wider text-dtx-muted truncate">{sub} · {label}</div>
      <div className="font-mono text-sm font-bold mt-0.5">{odds != null ? Number(odds).toFixed(2) : "—"}</div>
    </button>
  );
}
