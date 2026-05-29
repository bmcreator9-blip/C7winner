import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

interface Row {
  id: string;
  game: string;
  bet: number;
  payout: number;
  win: boolean;
  ts: string;
}

export function DtxBetHistory({ limit = 20 }: { limit?: number }) {
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("casino_bets")
        .select("id, game_type, bet_amount, payout, is_win, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (!mounted || !data) return;
      setRows(data.map((r) => ({
        id: r.id, game: r.game_type, bet: Number(r.bet_amount) || 0,
        payout: Number(r.payout) || 0, win: !!r.is_win,
        ts: new Date(r.created_at).toLocaleTimeString(),
      })));
    })();
    return () => { mounted = false; };
  }, [limit]);

  return (
    <div className="rounded-xl dtx-panel overflow-hidden">
      <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-dtx-border">
        <History className="h-3.5 w-3.5 text-dtx-mint" />
        <span className="font-display text-xs font-semibold uppercase tracking-wider text-dtx-text">
          My Bets
        </span>
      </div>
      <div className="max-h-[360px] overflow-y-auto dtx-scrollbar">
        {rows.length === 0 && (
          <div className="px-3 py-6 text-center text-xs text-dtx-muted">No bets yet — place your first.</div>
        )}
        {rows.map((r) => (
          <div key={r.id} className="grid grid-cols-12 px-3 py-2 text-xs border-b border-dtx-border/40">
            <div className="col-span-4 truncate text-dtx-text capitalize">{r.game}</div>
            <div className="col-span-3 text-dtx-muted">{r.ts}</div>
            <div className="col-span-2 text-right font-mono text-dtx-text">${r.bet.toFixed(2)}</div>
            <div className={cn("col-span-3 text-right font-mono font-semibold", r.win ? "text-dtx-win" : "text-dtx-loss")}>
              {r.win ? `+$${(r.payout - r.bet).toFixed(2)}` : `-$${r.bet.toFixed(2)}`}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
