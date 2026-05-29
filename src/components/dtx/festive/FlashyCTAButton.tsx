import { ButtonHTMLAttributes, forwardRef } from "react";
import { cn } from "@/lib/utils";

export const FlashyCTAButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(
  ({ className, children, ...rest }, ref) => (
    <button
      ref={ref}
      className={cn(
        "relative inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-extrabold uppercase tracking-wider text-dtx-bg",
        "bg-[image:var(--dtx-gradient-cta)] shadow-[0_8px_24px_-6px_hsl(var(--dtx-orange)/0.7)]",
        "motion-safe:animate-pulse-glow hover:scale-[1.03] active:scale-95 transition-transform",
        "before:absolute before:inset-0 before:rounded-xl before:bg-[linear-gradient(110deg,transparent_30%,rgba(255,255,255,0.5)_50%,transparent_70%)] before:bg-[length:200%_100%] motion-safe:before:animate-shimmer before:pointer-events-none",
        "disabled:opacity-50 disabled:animate-none disabled:cursor-not-allowed",
        className,
      )}
      {...rest}
    >
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </button>
  ),
);
FlashyCTAButton.displayName = "FlashyCTAButton";
