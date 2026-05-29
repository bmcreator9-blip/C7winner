import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Copy, Gift, Users, Coins, ArrowLeft, Clock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import UonoGameShell from "@/components/casino/UonoGameShell";

interface Stats {
  referral_code: string;
  referral_url: string;
  total_referred: number;
  rewarded: number;
  pending: number;
  total_earned: number;
  pending_rewards: number;
}

export default function DtxReferPage() {
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc("get_referral_stats");
      if (!error && data) setStats(data as unknown as Stats);
    })();
  }, []);

  const code = stats?.referral_code ?? "";
  const link = stats?.referral_url ?? `${window.location.origin}/?ref=${code}`;
  const shareMsg = `Hey! I'm playing at DreamX Casino and winning crypto! 🎰\nJoin with my link and get a welcome bonus:\n${link}`;

  const copy = async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); toast.success(`${label} copied`); }
    catch { toast.error("Copy failed"); }
  };

  const waUrl = `https://wa.me/?text=${encodeURIComponent(shareMsg)}`;
  const tgUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("🎰 Join me on DreamX Casino!")}`;
  const twUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareMsg)}`;

  return (
    <UonoGameShell title="Refer & Earn" icon="🎁">
      <div className="space-y-3 pb-6">
        <div
          className="rounded-2xl p-5 text-center relative overflow-hidden"
          style={{ background: "linear-gradient(135deg,#00802B 0%,#ffb800 100%)", boxShadow: "0 12px 36px rgba(255,184,0,0.4)" }}
        >
          <Gift className="h-10 w-10 mx-auto mb-2 text-white drop-shadow" />
          <div className="text-[11px] font-black tracking-[3px] text-white/90">💰 EARN FOR EVERY FRIEND</div>
          <div className="text-2xl font-extrabold text-white" style={{ fontFamily: "'Space Mono',monospace", textShadow: "0 2px 0 rgba(0,0,0,0.3)" }}>
            $5 USDT PER FRIEND
          </div>
          <div className="text-[10px] text-white/85 mt-1">+ $2 welcome bonus for them, on first $10 deposit</div>
        </div>

        {/* STATS */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-2xl p-3 text-center" style={{ background: "#150c2e", border: "1px solid #00e6ff33" }}>
            <Users className="h-4 w-4 mx-auto mb-1" style={{ color: "#00e6ff" }} />
            <div className="text-xl font-black text-white" style={{ fontFamily: "'Space Mono',monospace" }}>{stats?.total_referred ?? 0}</div>
            <div className="text-[9px] text-white/60 tracking-wider">REFERRED</div>
          </div>
          <div className="rounded-2xl p-3 text-center" style={{ background: "#150c2e", border: "1px solid #ffcc0033" }}>
            <Coins className="h-4 w-4 mx-auto mb-1" style={{ color: "#ffcc00" }} />
            <div className="text-xl font-black text-white" style={{ fontFamily: "'Space Mono',monospace" }}>${(stats?.total_earned ?? 0).toFixed(2)}</div>
            <div className="text-[9px] text-white/60 tracking-wider">EARNED</div>
          </div>
          <div className="rounded-2xl p-3 text-center" style={{ background: "#150c2e", border: "1px solid #ff2bd633" }}>
            <Clock className="h-4 w-4 mx-auto mb-1" style={{ color: "#ff2bd6" }} />
            <div className="text-xl font-black text-white" style={{ fontFamily: "'Space Mono',monospace" }}>${(stats?.pending_rewards ?? 0).toFixed(2)}</div>
            <div className="text-[9px] text-white/60 tracking-wider">PENDING</div>
          </div>
        </div>

        <div className="rounded-2xl p-4" style={{ background: "#150c2e", border: "1px solid rgba(255,0,200,0.22)" }}>
          <div className="text-[10px] tracking-[2px] text-white/50 mb-2">YOUR REFERRAL CODE</div>
          <div className="flex items-center gap-2">
            <div className="flex-1 rounded-lg px-3 py-2 font-black text-lg tracking-[3px] text-white" style={{ background: "#07060f", border: "1px solid #ff2bd644", fontFamily: "'Space Mono',monospace" }}>
              {code || "…"}
            </div>
            <button onClick={() => copy(code, "Code")} className="rounded-lg px-3 py-2 text-white" style={{ background: "linear-gradient(135deg,#ff2bd6,#7b2bff)" }} aria-label="Copy code">
              <Copy className="h-4 w-4" />
            </button>
          </div>

          <div className="text-[10px] tracking-[2px] text-white/50 mt-3 mb-2">YOUR LINK</div>
          <div className="flex items-center gap-2">
            <div className="flex-1 truncate rounded-lg px-3 py-2 text-xs text-white/80" style={{ background: "#07060f", border: "1px solid #00e6ff44" }}>
              {link}
            </div>
            <button onClick={() => copy(link, "Link")} className="rounded-lg px-3 py-2 text-white" style={{ background: "linear-gradient(135deg,#00e6ff,#7b2bff)" }} aria-label="Copy link">
              <Copy className="h-4 w-4" />
            </button>
          </div>

          {/* SHARE GRID */}
          <div className="grid grid-cols-4 gap-2 mt-3">
            <button onClick={() => copy(link, "Link")} className="rounded-xl py-3 font-bold text-[11px] text-white" style={{ background: "linear-gradient(135deg,#7b2bff,#ff2bd6)" }}>
              📋 Copy
            </button>
            <a href={waUrl} target="_blank" rel="noopener noreferrer" className="rounded-xl py-3 font-bold text-[11px] text-white text-center" style={{ background: "linear-gradient(135deg,#25D366,#128C7E)" }}>
              💬 WhatsApp
            </a>
            <a href={tgUrl} target="_blank" rel="noopener noreferrer" className="rounded-xl py-3 font-bold text-[11px] text-white text-center" style={{ background: "linear-gradient(135deg,#229ED9,#0088cc)" }}>
              📱 Telegram
            </a>
            <a href={twUrl} target="_blank" rel="noopener noreferrer" className="rounded-xl py-3 font-bold text-[11px] text-white text-center" style={{ background: "linear-gradient(135deg,#1DA1F2,#0d8bd9)" }}>
              🐦 Tweet
            </a>
          </div>
        </div>

        <div className="rounded-2xl p-4" style={{ background: "#150c2e", border: "1px solid rgba(255,255,255,0.08)" }}>
          <div className="text-[11px] font-black text-white tracking-wider mb-2">HOW IT WORKS</div>
          <ol className="space-y-2 text-xs text-white/80">
            <li><span className="text-[#ffcc00] font-bold">1.</span> Share your link with friends</li>
            <li><span className="text-[#ffcc00] font-bold">2.</span> They sign up & deposit $10+</li>
            <li><span className="text-[#ffcc00] font-bold">3.</span> You get $5 USDT, they get $2 USDT — instantly</li>
          </ol>
        </div>

        <Link to="/dtx" className="block text-center text-xs tracking-widest pt-2" style={{ color: "#3dd9a6" }}>
          <ArrowLeft className="h-3 w-3 inline mr-1" /> BACK TO LOBBY
        </Link>
      </div>
    </UonoGameShell>
  );
}
