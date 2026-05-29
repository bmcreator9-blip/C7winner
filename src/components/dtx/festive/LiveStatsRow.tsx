import { memo } from "react";
import CountUp from "./CountUp";
import JackpotTickCounter from "./JackpotTickCounter";

interface Props {
  livePlayers?: number;
  gamesToday?: number;
  bigWin?: number;
}

function LiveStatsRow({ livePlayers = 1247, gamesToday = 38924, bigWin = 8421.55 }: Props) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      <div className="glass-card flex items-center gap-3 px-4 py-3">
        <span className="live-dot" />
        <div>
          <div className="text-[10px] uppercase tracking-widest" style={{ color: "var(--c-muted)" }}>Live Players</div>
          <CountUp to={livePlayers} className="font-mono font-extrabold text-xl" />
        </div>
      </div>
      <div className="glass-card flex items-center gap-3 px-4 py-3">
        <span className="text-2xl">🎰</span>
        <div>
          <div className="text-[10px] uppercase tracking-widest" style={{ color: "var(--c-muted)" }}>Games Today</div>
          <CountUp to={gamesToday} className="font-mono font-extrabold text-xl" />
        </div>
      </div>
      <JackpotTickCounter />
      <div className="glass-card flex items-center gap-3 px-4 py-3">
        <span className="text-2xl">🏆</span>
        <div>
          <div className="text-[10px] uppercase tracking-widest" style={{ color: "var(--c-muted)" }}>Biggest Win</div>
          <CountUp to={bigWin} decimals={2} prefix="$" className="font-mono font-extrabold text-xl shimmer-text" />
        </div>
      </div>
    </div>
  );
}

export default memo(LiveStatsRow);
