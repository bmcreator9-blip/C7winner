import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { History } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ChevronDown } from "lucide-react";

interface Bet {
  id: string;
  bet_amount: number;
  multiplier: number | null;
  payout: number | null;
  profit: number | null;
  is_win: boolean | null;
  created_at: string | null;
}

export default function BetHistory({ gameType }: { gameType: string }) {
  const [bets, setBets] = useState<Bet[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("casino_bets")
        .select("id, bet_amount, multiplier, payout, profit, is_win, created_at")
        .eq("user_id", user.id)
        .eq("game_type", gameType)
        .order("created_at", { ascending: false })
        .limit(15);
      if (data) setBets(data);
    };
    load();
  }, [open, gameType]);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex items-center justify-between w-full py-2 px-3 rounded-xl bg-casino-surface border border-casino-border text-sm text-[hsl(222,15%,55%)] hover:text-white transition-colors">
        <div className="flex items-center gap-2">
          <History className="h-3.5 w-3.5" />
          <span className="font-medium">Bet History</span>
        </div>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-2 rounded-xl border border-casino-border overflow-hidden">
          {bets.length === 0 ? (
            <div className="p-4 text-center text-xs text-[hsl(222,15%,35%)]">No bets yet</div>
          ) : (
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-casino-border bg-casino-bg-from">
                    <th className="py-2 px-3 text-left text-[hsl(222,15%,42%)] font-medium">Bet</th>
                    <th className="py-2 px-3 text-center text-[hsl(222,15%,42%)] font-medium">Multi</th>
                    <th className="py-2 px-3 text-right text-[hsl(222,15%,42%)] font-medium">Profit</th>
                  </tr>
                </thead>
                <tbody>
                  {bets.map((bet) => (
                    <tr key={bet.id} className="border-b border-casino-border last:border-0">
                      <td className="py-2 px-3 text-white">{bet.bet_amount.toFixed(2)}</td>
                      <td className="py-2 px-3 text-center text-white">{bet.multiplier?.toFixed(2) ?? "—"}x</td>
                      <td className={`py-2 px-3 text-right font-semibold ${
                        bet.is_win ? "casino-neon-text" : "text-[hsl(1,83%,63%)]"
                      }`}>
                        {bet.is_win ? "+" : ""}{(bet.profit ?? 0).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
