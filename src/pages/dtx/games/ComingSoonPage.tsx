import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Sparkles, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import GamePageBackground from "@/components/games/primitives/GamePageBackground";
import GameHeader from "@/components/games/primitives/GameHeader";

interface Props { name: string; icon: string; }

export default function ComingSoonPage({ name, icon }: Props) {
  const navigate = useNavigate();
  const [notified, setNotified] = useState(false);
  const [loading, setLoading] = useState(false);
  const slug = name.toLowerCase().replace(/\s+/g, "-");

  const handleNotify = async () => {
    setLoading(true);
    const { error } = await supabase.rpc("request_game_launch_notify" as any, { p_game_id: slug });
    setLoading(false);
    if (error) { toast.error(error.message); return; }
    setNotified(true);
    toast.success("We'll ping you when it's live!");
  };

  return (
    <GamePageBackground>
      <GameHeader title={name} icon={icon} subtitle="COMING SOON" />
      <main className="px-3 pt-3 pb-24">
        <div
          className="text-center py-16 rounded-3xl relative overflow-hidden"
          style={{
            background: "linear-gradient(180deg, rgba(11,31,23,0.78), rgba(7,28,20,0.55))",
            backdropFilter: "blur(14px) saturate(160%)",
            WebkitBackdropFilter: "blur(14px) saturate(160%)",
            border: "1px solid var(--c-border)",
            boxShadow:
              "inset 0 1px 0 rgba(255,255,255,0.06), 0 24px 60px -30px rgba(0,0,0,0.9), 0 0 32px rgba(61,217,166,0.10)",
          }}
        >
          <div
            aria-hidden
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "radial-gradient(circle at 50% 0%, rgba(61,217,166,0.20), transparent 60%)",
            }}
          />
          <div className="relative">
            <div
              className="text-7xl mb-4"
              style={{ filter: "drop-shadow(0 0 22px var(--c-mint))" }}
            >
              {icon}
            </div>
            <Sparkles
              className="h-6 w-6 mx-auto mb-3"
              style={{ color: "var(--c-gold)" }}
            />
            <p
              className="text-[10px] tracking-[4px] mb-2 font-bold"
              style={{ color: "var(--c-mint)" }}
            >
              OPENING SOON
            </p>
            <h2
              className="text-2xl font-extrabold mb-6"
              style={{
                color: "var(--c-text)",
                letterSpacing: 1.2,
                textShadow: "0 2px 16px rgba(61,217,166,0.35)",
              }}
            >
              {name}
            </h2>

            <div className="flex flex-col gap-3 items-center px-6">
              {!notified ? (
                <button
                  onClick={handleNotify}
                  disabled={loading}
                  className="inline-flex items-center gap-2 rounded-full px-7 py-3 text-sm font-extrabold tracking-wider disabled:opacity-60 transition-transform active:scale-95"
                  style={{
                    background: "linear-gradient(135deg, var(--c-mint), var(--c-mint2))",
                    color: "#04100B",
                    boxShadow:
                      "0 0 24px rgba(61,217,166,0.45), inset 0 1px 0 rgba(255,255,255,0.25)",
                  }}
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  🔔 Notify Me When Live
                </button>
              ) : (
                <div
                  className="px-5 py-2.5 rounded-full font-bold text-sm"
                  style={{
                    background: "rgba(61,217,166,0.14)",
                    border: "1px solid var(--c-mint)",
                    color: "var(--c-mint)",
                    boxShadow: "0 0 14px rgba(61,217,166,0.25)",
                  }}
                >
                  ✅ You're on the list!
                </div>
              )}
              <button
                onClick={() => navigate("/dtx/mines")}
                className="rounded-full px-5 py-2 text-xs font-extrabold tracking-wider transition-transform active:scale-95"
                style={{
                  border: "1px solid var(--c-hairline)",
                  color: "var(--c-text)",
                  background: "rgba(61,217,166,0.05)",
                }}
              >
                ▶ Play Mines Instead →
              </button>
              <Link
                to="/dtx/games"
                className="text-xs tracking-[3px] font-bold"
                style={{ color: "var(--c-gold)" }}
              >
                ← BACK TO LOBBY
              </Link>
            </div>
          </div>
        </div>
      </main>
    </GamePageBackground>
  );
}
