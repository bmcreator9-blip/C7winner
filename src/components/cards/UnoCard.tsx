import { C7Card, cardLabel } from "@/lib/cards/types";
import { cn } from "@/lib/utils";

interface Props {
  card?: C7Card;
  faceDown?: boolean;
  playable?: boolean;
  dimmed?: boolean;
  size?: "sm" | "md" | "lg";
  onClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
}

export default function UnoCard({
  card, faceDown, playable, dimmed, size = "md", onClick, className, style, ariaLabel,
}: Props) {
  const color = faceDown ? "w" : card?.c ?? "w";
  const label = card ? cardLabel(card) : "";
  const sizeClass = size === "lg" ? "lg" : size === "sm" ? "sm" : "";
  const showChosen = card?.c === "w" && card.chosen;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      aria-label={ariaLabel ?? (faceDown ? "Card back" : `Card ${color} ${label}`)}
      data-color={color}
      style={style}
      className={cn(
        "c7c-card",
        sizeClass,
        faceDown && "is-flipped",
        playable && "is-playable",
        dimmed && "is-dimmed",
        !onClick && "cursor-default",
        className,
      )}
    >
      <span className="c7c-face">
        {!faceDown && card && (
          <>
            <span className="c7c-pip tl">{label}</span>
            <span className="c7c-center">{label}</span>
            <span className="c7c-pip br">{label}</span>
            {showChosen && (
              <span
                style={{
                  position: "absolute",
                  bottom: 6, left: "50%", transform: "translateX(-50%)",
                  width: 14, height: 14, borderRadius: "50%",
                  background:
                    showChosen === "r" ? "#ff4d4d" :
                    showChosen === "b" ? "#4d8dff" :
                    showChosen === "g" ? "#4caf50" : "#ffd64d",
                  boxShadow: "0 0 0 2px white",
                }}
              />
            )}
          </>
        )}
      </span>
      <span className="c7c-back" />
    </button>
  );
}
