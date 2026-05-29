interface Props {
  seat: number;
  label: string;
  cardCount: number;
  isActive: boolean;
  isYou?: boolean;
}

const SEAT_POS: Record<number, React.CSSProperties> = {
  // 0 = bottom (you), 1 = left, 2 = top, 3 = right
  0: { left: "50%", bottom: 12, transform: "translateX(-50%)" },
  1: { left: 12, top: "50%", transform: "translateY(-50%)" },
  2: { left: "50%", top: 12, transform: "translateX(-50%)" },
  3: { right: 12, top: "50%", transform: "translateY(-50%)" },
};

export default function PlayerSeat({ seat, label, cardCount, isActive, isYou }: Props) {
  return (
    <div
      className={`c7c-seat absolute flex flex-col items-center gap-1 px-3 py-2 rounded-2xl ${isActive ? "is-active" : ""}`}
      style={{
        ...SEAT_POS[seat],
        background: "rgba(4, 16, 11, 0.7)",
        border: `2px solid ${isActive ? "#3DD9A6" : "rgba(255,255,255,0.12)"}`,
        backdropFilter: "blur(8px)",
        minWidth: 86,
      }}
    >
      <div
        className="flex items-center justify-center rounded-full font-black"
        style={{
          width: 36, height: 36,
          background: isYou
            ? "linear-gradient(135deg, #3DD9A6, #2aa37b)"
            : "linear-gradient(135deg, #ff8d2a, #c4631a)",
          color: "#04100B",
          fontFamily: "Syne, sans-serif",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.5)",
        }}
      >
        {isYou ? "YOU" : `B${seat}`}
      </div>
      <div className="text-[10px] text-white/80 font-bold tracking-wider uppercase">{label}</div>
      <div
        className="text-xs font-black tabular-nums px-2 py-0.5 rounded-full"
        style={{
          background: "rgba(255,204,0,0.18)",
          color: "#FFCC00",
          fontFamily: "Space Mono, monospace",
        }}
      >
        🂠 {cardCount}
      </div>
    </div>
  );
}
