import { ReactNode } from "react";
import { DtxTheme } from "./themes";
import { cn } from "@/lib/utils";

interface DtxHeroProps {
  theme: DtxTheme;
  compact?: boolean;
  children?: ReactNode;
  rightSlot?: ReactNode;
}

export function DtxHero({ theme, compact, children, rightSlot }: DtxHeroProps) {
  return (
    <section
      key={theme.key}
      className={cn(
        "relative overflow-hidden rounded-2xl dtx-shimmer-border dtx-vignette animate-fade-in",
        compact ? "min-h-[220px]" : "min-h-[340px] sm:min-h-[420px]",
      )}
    >
      {/* Background image */}
      <div className="absolute inset-0">
        <img
          src={theme.image}
          alt=""
          className="absolute inset-0 h-full w-full object-cover dtx-bg-pan"
          loading="eager"
          decoding="async"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-dtx-bg via-dtx-bg/60 to-dtx-bg/10" />
        <div className="absolute inset-0 bg-gradient-to-r from-dtx-bg/85 via-dtx-bg/40 to-transparent" />
      </div>

      <div className="relative z-10 flex h-full flex-col justify-end p-6 sm:p-10">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-xl">
            <span
              className={cn(
                "inline-flex items-center gap-2 rounded-full bg-black/40 backdrop-blur px-3 py-1 ring-1 ring-dtx-mint/40 text-[11px] uppercase tracking-[0.2em]",
                theme.accent,
              )}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-dtx-mint animate-pulse" />
              {theme.eyebrow}
            </span>
            <h1 className="mt-4 font-display text-3xl sm:text-5xl lg:text-6xl font-bold leading-[1.05] text-dtx-text dtx-text-glow">
              {theme.title}
            </h1>
            <p className="mt-3 max-w-lg text-sm sm:text-base text-dtx-muted">
              {theme.subtitle}
            </p>
            {children && <div className="mt-5">{children}</div>}
          </div>
          {rightSlot && <div className="shrink-0">{rightSlot}</div>}
        </div>
      </div>
    </section>
  );
}
