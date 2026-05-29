import { useEffect, useState } from "react";

import { Activity } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

interface LiveBet {
  id: string;
  user: string;
  game: string;
  bet: number;
  multiplier: number | null;
  payout: number;
  win: boolean;
  ts: number;
}

const GAME_LABEL: Record<string, string> = {
  crash: "Crash", mines: "Mines", dice: "Dice", plinko: "Plinko",
  coinflip: "Coinflip", limbo: "Limbo", wheel: "Wheel", keno: "Keno", hilo: "Hi-Lo",
};

function anonId(uid: string) {
  return uid.slice(0, 4) + "…" + uid.slice(-3);
}

export function DtxLiveBets({ max = 12 }: { max?: number }) {
  const [bets, setBets] = useState<LiveBet[]>([]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data } = await supabase
        .from("casino_bets")
        .select("id, user_id, game_type, bet_amount, multiplier, payout, is_win, created_at")
        .order("created_at", { ascending: false })
        .limit(max);
      if (!mounted || !data) return;
      setBets(
        data.map((b) => ({
          id: b.id,
          user: anonId(b.user_id),
          game: GAME_LABEL[b.game_type] ?? b.game_type,
          bet: Number(b.bet_amount) || 0,
          multiplier: b.multiplier ? Number(b.multiplier) : null,
          payout: Number(b.payout) || 0,
          win: !!b.is_win,
          ts: new Date(b.created_at).getTime(),
        })),
      );
    })();

    const channel = supabase
      .channel("dtx-live-bets")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "casino_bets" },
        (payload) => {
          const b = payload.new as Record<string, unknown>;
          const next: LiveBet = {
            id: String(b.id),
            user: anonId(String(b.user_id)),
            game: GAME_LABEL[String(b.game_type)] ?? String(b.game_type),
            bet: Number(b.bet_amount) || 0,
            multiplier: b.multiplier ? Number(b.multiplier) : null,
            payout: Number(b.payout) || 0,
            win: !!b.is_win,
            ts: Date.now(),
          };
          setBets((prev) => [next, ...prev].slice(0, max));
        },
      )
      .subscribe();

    return () => {
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, [max]);

  return (
    <div className="rounded-xl dtx-panel overflow-hidden">
      <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-dtx-border">
        <Activity className="h-3.5 w-3.5 text-dtx-mint animate-pulse" />
        <span className="font-display text-xs font-semibold uppercase tracking-wider text-dtx-text">
          Live Bets
        </span>
        <span className="ml-auto text-[10px] text-dtx-muted">global</span>
      </div>

      <div className="grid grid-cols-12 px-3 py-1.5 text-[10px] uppercase tracking-wider text-dtx-muted border-b border-dtx-border/60">
        <div className="col-span-3">Player</div>
        <div className="col-span-3">Game</div>
        <div className="col-span-2 text-right">Bet</div>
        <div className="col-span-2 text-right">Mult</div>
        <div className="col-span-2 text-right">Payout</div>
      </div>

      <div className="max-h-[420px] overflow-y-auto dtx-scrollbar">
        {bets.length === 0 && (
          <div className="px-3 py-6 text-center text-xs text-dtx-muted">
            Waiting for live action…
          </div>
        )}
        {bets.map((b) => (
          <div
            key={b.id}
            className="grid grid-cols-12 items-center px-3 py-2 text-xs border-b border-dtx-border/40 animate-fade-in"
          >
            <div className="col-span-3 truncate font-mono text-dtx-muted">{b.user}</div>
            <div className="col-span-3 truncate text-dtx-text">{b.game}</div>
            <div className="col-span-2 text-right font-mono tabular-nums text-dtx-text">
              ${b.bet.toFixed(2)}
            </div>
            <div className="col-span-2 text-right font-mono tabular-nums text-dtx-mint">
              {b.multiplier ? `${b.multiplier.toFixed(2)}×` : "—"}
            </div>
            <div
              className={cn(
                "col-span-2 text-right font-mono tabular-nums font-semibold",
                b.win ? "text-dtx-win" : "text-dtx-loss",
              )}
            >
              {b.win ? `$${b.payout.toFixed(2)}` : "—"}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
