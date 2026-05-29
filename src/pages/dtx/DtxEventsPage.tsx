import { Link } from "react-router-dom";
import { Calendar, Trophy, Zap, Gift, Flame, Crown, ArrowLeft } from "lucide-react";
import UonoGameShell from "@/components/casino/UonoGameShell";

type EventItem = {
  id: string;
  title: string;
  subtitle: string;
  prize: string;
  ends: string;
  icon: any;
  gradient: string;
  badge?: string;
};

const EVENTS: EventItem[] = [
  {
    id: "weekend-blast",
    title: "Weekend Cashback Blast",
    subtitle: "10% cashback on all losses, every weekend",
    prize: "₹50,000 Pool",
    ends: "Ends Sunday 11:59 PM",
    icon: Gift,
    gradient: "linear-gradient(135deg,#ff2bd6 0%,#7b2bff 100%)",
    badge: "LIVE",
  },
  {
    id: "crash-king",
    title: "Crash King Tournament",
    subtitle: "Top 100 highest multipliers win prizes",
    prize: "₹2,50,000",
    ends: "5 days left",
    icon: Trophy,
    gradient: "linear-gradient(135deg,#ffcc00 0%,#ff8800 100%)",
    badge: "HOT",
  },
  {
    id: "mines-mania",
    title: "Mines Mania",
    subtitle: "Hit 10 mines in a row to claim bonus",
    prize: "₹10,000 Daily",
    ends: "Daily reset 00:00 IST",
    icon: Flame,
    gradient: "linear-gradient(135deg,#3dd9a6 0%,#00bb44 100%)",
  },
  {
    id: "vip-thunder",
    title: "VIP Thunder Hour",
    subtitle: "2x XP every Friday 8–9 PM",
    prize: "Exclusive",
    ends: "Friday weekly",
    icon: Crown,
    gradient: "linear-gradient(135deg,#00e6ff 0%,#7b2bff 100%)",
  },
  {
    id: "instant-rain",
    title: "Instant Rain",
    subtitle: "Random ₹10–₹500 drops every hour",
    prize: "Random",
    ends: "Hourly",
    icon: Zap,
    gradient: "linear-gradient(135deg,#ff3a5e 0%,#ff8800 100%)",
  },
];

export default function DtxEventsPage() {
  return (
    <UonoGameShell title="Events" icon="🎉">
      <div className="space-y-3 pb-6">
        <div className="rounded-2xl p-4 text-center" style={{ background: "linear-gradient(135deg,#1a0b3d 0%,#3a1b5d 100%)", border: "1px solid #ffcc0044" }}>
          <Calendar className="h-6 w-6 mx-auto mb-1" style={{ color: "#ffcc00" }} />
          <div className="text-[11px] tracking-[3px] font-black" style={{ color: "#ffcc00" }}>LIVE EVENTS &amp; TOURNAMENTS</div>
          <div className="text-[10px] text-white/70 mt-1">Win cash, bonuses & VIP perks</div>
        </div>

        {EVENTS.map((e) => (
          <div key={e.id} className="rounded-2xl p-4 relative overflow-hidden" style={{ background: "#150c2e", border: "1px solid rgba(255,255,255,0.1)" }}>
            <div className="absolute -top-8 -right-8 h-24 w-24 rounded-full opacity-30" style={{ background: e.gradient }} />
            <div className="flex items-start gap-3 relative">
              <div className="h-12 w-12 rounded-xl grid place-items-center shrink-0" style={{ background: e.gradient, boxShadow: "0 6px 18px rgba(0,0,0,0.4)" }}>
                <e.icon className="h-6 w-6 text-white" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-black text-white text-sm">{e.title}</h3>
                  {e.badge && (
                    <span className="text-[8px] font-black px-1.5 py-0.5 rounded" style={{ background: "#ff2bd6", color: "#fff", letterSpacing: 1 }}>
                      {e.badge}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-white/65 mt-0.5">{e.subtitle}</p>
                <div className="flex items-center justify-between mt-2">
                  <span className="text-xs font-black" style={{ color: "#ffcc00", fontFamily: "'Space Mono',monospace" }}>{e.prize}</span>
                  <span className="text-[10px] text-white/50">{e.ends}</span>
                </div>
              </div>
            </div>
            <Link to="/dtx" className="block mt-3 text-center text-[11px] font-black tracking-widest rounded-lg py-2" style={{ background: "rgba(255,255,255,0.06)", color: "#fff", border: "1px solid rgba(255,255,255,0.1)" }}>
              JOIN NOW ›
            </Link>
          </div>
        ))}

        <Link to="/dtx" className="block text-center text-xs tracking-widest pt-2" style={{ color: "#3dd9a6" }}>
          <ArrowLeft className="h-3 w-3 inline mr-1" /> BACK TO LOBBY
        </Link>
      </div>
    </UonoGameShell>
  );
}
