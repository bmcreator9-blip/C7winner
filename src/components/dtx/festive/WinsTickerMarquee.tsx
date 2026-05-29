import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

interface Win { id: string; user: string; game: string; amount: number; }

const LABEL: Record<string, string> = {
  crash: "Crash", mines: "Mines", dice: "Dice", plinko: "Plinko",
  coinflip: "Coinflip", limbo: "Limbo", wheel: "Wheel", keno: "Keno", hilo: "Hi-Lo",
  aviator: "Aviator", "aviator-2": "Aviator II", jetx: "JetX",
};

const FALLBACK: Win[] = [
  { id: "f1", user: "User123",  game: "Crash",   amount: 240 },
  { id: "f2", user: "Rohit",    game: "Aviator", amount: 124 },
  { id: "f3", user: "Priya",    game: "Mines",   amount: 86  },
  { id: "f4", user: "Arjun",    game: "Plinko",  amount: 312 },
  { id: "f5", user: "Neha",     game: "Wheel",   amount: 58  },
];

function nameFromEmail(email?: string | null) {
  if (!email) return "Player";
  return email.split("@")[0].slice(0, 8);
}

export default function WinsTickerMarquee() {
  const [wins, setWins] = useState<Win[]>([]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data: bets } = await supabase
        .from("casino_bets")
        .select("id, user_id, game_type, payout, is_win, created_at")
        .eq("is_win", true)
        .gt("payout", 0)
        .order("created_at", { ascending: false })
        .limit(15);

      if (!mounted) return;
      if (!bets || bets.length === 0) { setWins(FALLBACK); return; }

      const ids = Array.from(new Set(bets.map((b: any) => b.user_id))).filter(Boolean);
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, display_name, email")
        .in("id", ids as string[]);

      const byId = new Map<string, { display_name?: string | null; email?: string | null }>();
      (profs ?? []).forEach((p: any) => byId.set(p.id, p));

      setWins(bets.map((b: any) => {
        const p = byId.get(b.user_id);
        const user = (p?.display_name && String(p.display_name).slice(0, 12)) || nameFromEmail(p?.email);
        return {
          id: b.id,
          user,
          game: LABEL[b.game_type] ?? b.game_type,
          amount: Number(b.payout) || 0,
        };
      }));
    })();

    const ch = supabase.channel("wins-ticker")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "casino_bets" }, async (p) => {
        const b: any = p.new;
        if (!b.is_win || !(Number(b.payout) > 0)) return;
        const { data: prof } = await supabase
          .from("profiles").select("display_name, email").eq("id", b.user_id).maybeSingle();
        const user = (prof?.display_name && String(prof.display_name).slice(0, 12)) || nameFromEmail(prof?.email);
        setWins(prev => [{
          id: String(b.id),
          user,
          game: LABEL[b.game_type] ?? b.game_type,
          amount: Number(b.payout) || 0,
        }, ...prev.filter(w => !w.id.startsWith("f"))].slice(0, 15));
      })
      .subscribe();

    return () => { mounted = false; supabase.removeChannel(ch); };
  }, []);

  if (wins.length === 0) return null;
  const items = [...wins, ...wins];

  return (
    <div className="glass-card overflow-hidden py-3 px-2 mt-4">
      <div className="flex items-center gap-2 px-3 mb-2">
        <span className="live-dot" />
        <span className="text-[10px] uppercase tracking-widest text-[var(--c-muted)] font-bold">Live Wins</span>
      </div>
      <div className="overflow-hidden">
        <div className="marquee-track">
          {items.map((w, i) => (
            <span key={`${w.id}-${i}`} className="inline-flex items-center gap-2 px-4 text-sm">
              <span style={{ color: "var(--c-success)" }} className="font-mono font-bold">● {w.user}</span>
              <span className="text-[var(--c-muted)]">won</span>
              <span style={{ color: "var(--c-gold)" }} className="font-mono font-extrabold">${w.amount.toFixed(2)}</span>
              <span className="text-[var(--c-muted)]">on</span>
              <span className="text-[var(--c-text)] font-semibold">{w.game}</span>
              <span className="text-[var(--c-muted)] mx-2">·</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
