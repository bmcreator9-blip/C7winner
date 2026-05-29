import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Props { name: string; icon: string; }

export default function LiveComingSoonPage({ name, icon }: Props) {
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
    <div className="relative min-h-screen flex flex-col items-center justify-center gap-4 px-6 overflow-hidden"
      style={{ background: "#0a0a0a", color: "#fff" }}>
      <div className="absolute pointer-events-none" style={{
        width: 320, height: 320, borderRadius: "50%",
        background: "radial-gradient(circle, rgba(255,51,85,0.28), transparent 70%)",
        filter: "blur(40px)", animation: "live-pulse 2s ease-in-out infinite",
      }} />
      <style>{`
        @keyframes live-pulse { 0%,100%{opacity:.4;transform:scale(1)} 50%{opacity:.9;transform:scale(1.12)} }
        @keyframes live-float { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-8px)} }
        @keyframes live-badge { 0%,100%{box-shadow:0 0 12px rgba(255,51,85,.5)} 50%{box-shadow:0 0 24px rgba(255,51,85,.9)} }
      `}</style>

      <div className="relative text-7xl" style={{ filter: "drop-shadow(0 0 24px #ff3355)", animation: "live-float 3s ease-in-out infinite" }}>{icon}</div>

      <div className="relative text-[11px] font-black tracking-[3px] px-4 py-1 rounded-full"
        style={{ background: "#ff3355", color: "#fff", animation: "live-badge 1.5s infinite" }}>
        ● LIVE DEALER
      </div>

      <h1 className="relative text-3xl font-black text-center">{name}</h1>
      <p className="relative text-center max-w-xs leading-relaxed" style={{ color: "#9aa0a6", fontSize: 14 }}>
        We're setting up live dealer tables for the ultimate real-time experience!
      </p>

      {!notified ? (
        <button onClick={handleNotify} disabled={loading}
          className="relative inline-flex items-center gap-2 px-7 py-3.5 rounded-xl font-black text-[15px] disabled:opacity-60"
          style={{ background: "linear-gradient(135deg,#ff8d2a,#ffcc00)", color: "#000", boxShadow: "0 8px 24px rgba(255,141,42,0.35)" }}>
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          🔔 Notify Me When Live
        </button>
      ) : (
        <div className="relative px-6 py-3 rounded-xl font-bold"
          style={{ background: "rgba(61,217,166,0.1)", border: "1px solid #3dd9a6", color: "#3dd9a6" }}>
          ✅ You're on the list!
        </div>
      )}

      <button onClick={() => navigate("/dtx/games")} className="relative mt-2 text-sm" style={{ color: "#9aa0a6" }}>
        ← Back to Games
      </button>
    </div>
  );
}
