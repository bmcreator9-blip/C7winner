import { Trophy } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { USDT_INR_RATE } from "./currency";

interface WinTicker {
  player: string;
  game: string;
  amountInr: number;
}

const SEED: WinTicker[] = [
  { player: "RajKing", game: "Crash", amountInr: 124500 },
  { player: "Aarav.99", game: "Mines", amountInr: 87200 },
  { player: "Pooja_S", game: "Roulette", amountInr: 45000 },
  { player: "TigerX", game: "Plinko", amountInr: 210800 },
  { player: "DesiBoss", game: "Slots", amountInr: 56300 },
  { player: "MumbaiAce", game: "Dice", amountInr: 33900 },
  { player: "VijayWin", game: "Wheel", amountInr: 99100 },
  { player: "Neha_42", game: "Hi-Lo", amountInr: 18450 },
];

const GAME_LABEL: Record<string, string> = {
  crash: "Crash", mines: "Mines", dice: "Dice", plinko: "Plinko",
  wheel: "Wheel", limbo: "Limbo", slots: "Slots", roulette: "Roulette",
  blackjack: "Blackjack", baccarat: "Baccarat", "hi-lo": "Hi-Lo", keno: "Keno",
  coinflip: "Coinflip",
};

export function WinnersMarquee() {
  const [items, setItems] = useState<WinTicker[]>(SEED);

  // Optional realtime: pulls last 8 wins from `bets` table when available
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { data } = await supabase
          .from("bets" as any)
          .select("game_type, payout, profiles(display_name)")
          .gt("payout", 0)
          .order("created_at", { ascending: false })
          .limit(12);
        if (mounted && Array.isArray(data) && data.length) {
          const mapped = data
            .map((b: any) => ({
              player: b?.profiles?.display_name || "Player" + Math.floor(Math.random() * 999),
              game: GAME_LABEL[b?.game_type] || (b?.game_type || "Game"),
              amountInr: Math.round(Number(b?.payout || 0) * USDT_INR_RATE),
            }))
            .filter((x) => x.amountInr > 0);
          if (mapped.length >= 4) setItems(mapped);
        }
      } catch { /* fall back to seed */ }
    })();
    return () => { mounted = false; };
  }, []);

  // Duplicate list for seamless loop
  const loop = useMemo(() => [...items, ...items], [items]);

  return (
    <div
      className="relative overflow-hidden rounded-full ring-1 ring-dtx-gold/40 bg-dtx-bg/70 backdrop-blur-md"
      aria-label="Recent winners ticker"
    >
      <div className="absolute left-0 top-0 bottom-0 z-10 flex items-center gap-1.5 px-3 bg-[image:var(--dtx-gradient-gold)] text-dtx-bg font-extrabold text-[10px] uppercase tracking-wider rounded-l-full shadow-[0_0_18px_hsl(var(--dtx-gold)/0.6)]">
        <Trophy className="h-3.5 w-3.5" />
        Big Wins
      </div>
      <div className="pl-24 py-2 motion-safe:animate-marquee whitespace-nowrap flex gap-8 will-change-transform">
        {loop.map((w, i) => (
          <span key={i} className="text-xs sm:text-sm text-dtx-text inline-flex items-center gap-2">
            <span className="text-dtx-mint-bright">🎉</span>
            <span className="font-semibold text-dtx-gold">{w.player}</span>
            <span className="text-dtx-muted">won</span>
            <span className="font-mono font-bold text-dtx-green-win">₹{w.amountInr.toLocaleString("en-IN")}</span>
            <span className="text-dtx-muted">on</span>
            <span className="font-semibold text-dtx-neon-pink">{w.game}</span>
            <span className="text-dtx-border">•</span>
          </span>
        ))}
      </div>
    </div>
  );
}
