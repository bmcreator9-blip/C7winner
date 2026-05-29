import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

interface Props {
  gameType: string;
  limit?: number;
}

interface Row {
  id: string;
  bet_amount: number;
  payout: number | null;
  multiplier: number | null;
  created_at: string;
}

/**
 * Atomic history primitive. Each game page composes it directly.
 */
export default function GameHistoryFeed({ gameType, limit = 10 }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth?.user) { setLoading(false); return; }
      const { data } = await supabase
        .from("game_sessions")
        .select("id, bet_amount, payout, multiplier, created_at")
        .eq("user_id", auth.user.id)
        .eq("game_type", gameType)
        .eq("status", "completed")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (!cancelled) {
        setRows((data ?? []) as Row[]);
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [gameType, limit]);

  return (
    <section
      className="mt-4 rounded-2xl p-3"
      style={{
        background: "linear-gradient(180deg, rgba(11,31,23,0.72), rgba(7,28,20,0.55))",
        backdropFilter: "blur(10px) saturate(140%)",
        WebkitBackdropFilter: "blur(10px) saturate(140%)",
        border: "1px solid var(--c-border)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.04), 0 8px 24px -16px rgba(0,0,0,0.7)",
      }}
    >
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-[10px] tracking-[3px] font-bold" style={{ color: "var(--c-mint)" }}>
          MY RECENT PLAYS
        </h3>
        <span className="text-[10px]" style={{ color: "var(--c-muted)" }}>{rows.length}</span>
      </div>
      {loading ? (
        <div className="py-4 text-center text-xs" style={{ color: "var(--c-muted)" }}>Loading…</div>
      ) : rows.length === 0 ? (
        <div className="py-4 text-center text-xs" style={{ color: "var(--c-muted)" }}>No bets yet</div>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((r) => {
            const won = (r.payout ?? 0) > 0;
            return (
              <li
                key={r.id}
                className="flex items-center justify-between text-[11px] tabular-nums rounded-lg px-2 py-1"
                style={{ background: "rgba(61,217,166,0.04)", border: "1px solid rgba(61,217,166,0.08)" }}
              >
                <span style={{ color: "var(--c-muted)" }}>
                  {new Date(r.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
                <span style={{ color: "var(--c-text)" }}>${Number(r.bet_amount).toFixed(2)}</span>
                <span style={{
                  color: won ? "var(--c-mint)" : "var(--c-danger)",
                  fontWeight: 800,
                  textShadow: won ? "0 0 8px rgba(61,217,166,0.45)" : "none",
                }}>
                  {won ? "+" : ""}{Number(r.payout ?? 0).toFixed(2)}
                </span>
                <span style={{ color: "var(--c-gold)", fontFamily: "'Space Mono', monospace" }}>
                  {r.multiplier ? `${Number(r.multiplier).toFixed(2)}x` : "—"}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
