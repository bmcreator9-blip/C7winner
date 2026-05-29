import { ReactNode } from "react";
import { useNavigate } from "react-router-dom";

interface Props {
  icon: ReactNode;
  title: string;
  description?: string;
  ctaLabel?: string;
  ctaTo?: string;
  onCta?: () => void;
}

export default function EmptyState({ icon, title, description, ctaLabel, ctaTo, onCta }: Props) {
  const navigate = useNavigate();
  return (
    <div className="flex flex-col items-center text-center px-6 py-12">
      <div
        className="w-16 h-16 rounded-full flex items-center justify-center mb-4"
        style={{
          background: "hsl(var(--dtx-mint) / 0.10)",
          border: "1px solid hsl(var(--dtx-mint) / 0.25)",
        }}
      >
        {icon}
      </div>
      <h3 className="text-base font-black" style={{ fontFamily: "Syne, sans-serif" }}>
        {title}
      </h3>
      {description && (
        <p className="text-xs text-dtx-muted mt-1.5 max-w-[260px] leading-relaxed">{description}</p>
      )}
      {(ctaLabel && (ctaTo || onCta)) && (
        <button
          onClick={() => (onCta ? onCta() : ctaTo && navigate(ctaTo))}
          className="mt-5 px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-transform active:scale-95"
          style={{
            background: "var(--dtx-gradient-cta)",
            color: "hsl(var(--dtx-bg))",
            boxShadow: "0 6px 18px hsl(var(--dtx-mint) / 0.35)",
          }}
        >
          {ctaLabel}
        </button>
      )}
    </div>
  );
}
