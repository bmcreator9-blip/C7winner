import { useEffect, useState, useRef } from "react";
import { useUonoTheme, applyUonoTheme, THEME_LIST } from "@/lib/uonoTheme";
import { Palette, Check } from "lucide-react";

/** Auto-applies theme on mount + on change. Mount once near the app root. */
export function UonoThemeSync() {
  const { key } = useUonoTheme();
  useEffect(() => { applyUonoTheme(key); }, [key]);
  return null;
}

/** Compact theme switcher button (header-friendly). */
export default function UonoThemeSwitcher({ compact = false }: { compact?: boolean }) {
  const { key, setTheme } = useUonoTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center justify-center rounded-full"
        style={{
          width: compact ? 32 : 36,
          height: compact ? 32 : 36,
          background: "var(--uono-surface)",
          border: "1px solid var(--uono-border)",
          color: "var(--uono-accent)",
        }}
        aria-label="Theme switcher"
      >
        <Palette className="h-4 w-4" />
      </button>

      {open && (
        <div
          className="absolute right-0 mt-2 z-50 rounded-xl overflow-hidden animate-fade-in"
          style={{
            background: "var(--uono-surface)",
            border: "1px solid var(--uono-border)",
            minWidth: 160,
            boxShadow: "0 12px 40px rgba(0,0,0,0.6)",
          }}
        >
          <div
            className="px-3 py-2 text-[9px] font-extrabold tracking-[3px]"
            style={{ color: "var(--uono-text-dim)", borderBottom: "1px solid var(--uono-border)" }}
          >
            THEME
          </div>
          {THEME_LIST.map((t) => {
            const active = t.key === key;
            return (
              <button
                key={t.key}
                onClick={() => { setTheme(t.key); setOpen(false); }}
                className="w-full flex items-center gap-2 px-3 py-2.5 text-left transition-colors"
                style={{
                  background: active ? "var(--uono-accent-soft)" : "transparent",
                  color: "var(--uono-text)",
                  borderBottom: "1px solid var(--uono-border)",
                  fontFamily: "var(--uono-font)",
                }}
                onMouseEnter={(e) => { if (!active) (e.currentTarget.style.background = "var(--uono-surface-2)"); }}
                onMouseLeave={(e) => { if (!active) (e.currentTarget.style.background = "transparent"); }}
              >
                <span className="text-base">{t.icon}</span>
                <span className="flex-1 text-xs font-bold tracking-wider uppercase">{t.label}</span>
                {active && <Check className="h-3.5 w-3.5" style={{ color: "var(--uono-accent)" }} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
