import { create } from "zustand";
import { persist } from "zustand/middleware";

export type UonoThemeKey = "dark" | "neon" | "gold" | "matrix" | "white";

export interface UonoTheme {
  key: UonoThemeKey;
  label: string;
  icon: string;
  /** CSS variables applied to <html data-uono-theme="..."> */
  vars: Record<string, string>;
  /** Color tokens used by canvas (no var()) */
  canvas: {
    bgTop: string;
    bgMid: string;
    bgBot: string;
    glow: string;        // sun/cloud halo
    star: string;        // star color
    grid: string;        // grid lines
    axis: string;        // axes
    trail: string;       // trail rgb (no alpha) e.g. "255,180,40"
    trailCrash: string;  // crash trail rgb
    text: string;        // overlay text
  };
}

const make = (
  key: UonoThemeKey,
  label: string,
  icon: string,
  v: {
    bg: string; bg2: string; surface: string; surface2: string; border: string;
    text: string; textDim: string;
    accent: string; accentSoft: string; accent2: string;
    ctaFrom: string; ctaTo: string; ctaText: string;
    danger: string; warn: string;
    fontFamily?: string;
  },
  canvas: UonoTheme["canvas"],
): UonoTheme => ({
  key, label, icon,
  vars: {
    "--uono-bg": v.bg,
    "--uono-bg-2": v.bg2,
    "--uono-surface": v.surface,
    "--uono-surface-2": v.surface2,
    "--uono-border": v.border,
    "--uono-text": v.text,
    "--uono-text-dim": v.textDim,
    "--uono-accent": v.accent,
    "--uono-accent-soft": v.accentSoft,
    "--uono-accent-2": v.accent2,
    "--uono-cta-from": v.ctaFrom,
    "--uono-cta-to": v.ctaTo,
    "--uono-cta-text": v.ctaText,
    "--uono-danger": v.danger,
    "--uono-warn": v.warn,
    "--uono-font": v.fontFamily ?? "'Courier New', monospace",
  },
  canvas,
});

export const THEMES: Record<UonoThemeKey, UonoTheme> = {
  dark: make("dark", "Dark", "🌙", {
    // UONO Play theme — near-black canvas, mint/teal primary, orange/gold accent.
    bg: "#0a0a0a", bg2: "#0e1410", surface: "#14181a", surface2: "#1a1f1c",
    border: "rgba(61,217,166,0.22)", text: "#ffffff", textDim: "rgba(255,255,255,0.55)",
    accent: "#3dd9a6", accentSoft: "rgba(61,217,166,0.16)", accent2: "#ff8d2a",
    ctaFrom: "#3dd9a6", ctaTo: "#2bb888", ctaText: "#04140d",
    danger: "#ff4d6d", warn: "#ff8d2a",
  }, {
    bgTop: "#0e1410", bgMid: "#0a0a0a", bgBot: "#050706",
    glow: "rgba(61,217,166,0.18)", star: "200,255,230",
    grid: "rgba(61,217,166,0.10)", axis: "rgba(255,141,42,0.45)",
    trail: "61,217,166", trailCrash: "255,77,109", text: "#ff4d6d",
  }),


  neon: make("neon", "Neon", "💜", {
    bg: "#041a0a", bg2: "#06021a", surface: "#13072a", surface2: "#0d0420",
    border: "rgba(255,0,200,0.25)", text: "#ffffff", textDim: "rgba(255,255,255,0.55)",
    accent: "#ff00c8", accentSoft: "rgba(255,0,200,0.18)", accent2: "#00e0ff",
    ctaFrom: "#ff00c8", ctaTo: "#00e0ff", ctaText: "#fff",
    danger: "#ff3a3a", warn: "#ffaa00",
  }, {
    bgTop: "#1a0440", bgMid: "#0a0220", bgBot: "#04010a",
    glow: "rgba(0,224,255,0.18)", star: "255,200,255",
    grid: "rgba(255,0,200,0.10)", axis: "rgba(0,224,255,0.45)",
    trail: "255,0,200", trailCrash: "255,80,80", text: "#ff3a3a",
  }),

  gold: make("gold", "Gold", "👑", {
    bg: "#1a1206", bg2: "#0e0903", surface: "#1f1608", surface2: "#150f05",
    border: "rgba(255,200,40,0.28)", text: "#fff5d6", textDim: "rgba(255,235,180,0.55)",
    accent: "#ffcc00", accentSoft: "rgba(255,204,0,0.18)", accent2: "#ff8800",
    ctaFrom: "#ffd700", ctaTo: "#ff8800", ctaText: "#1a0e00",
    danger: "#ff3a3a", warn: "#ffaa00",
  }, {
    bgTop: "#2a1a04", bgMid: "#1a1004", bgBot: "#0c0602",
    glow: "rgba(255,204,0,0.20)", star: "255,235,180",
    grid: "rgba(255,204,0,0.10)", axis: "rgba(255,204,0,0.45)",
    trail: "255,204,0", trailCrash: "255,80,40", text: "#ff3a3a",
  }),

  matrix: make("matrix", "Matrix", "💻", {
    bg: "#000000", bg2: "#000000", surface: "#040a04", surface2: "#020602",
    border: "rgba(0,255,65,0.25)", text: "#00ff41", textDim: "rgba(0,255,65,0.55)",
    accent: "#00ff41", accentSoft: "rgba(0,255,65,0.15)", accent2: "#39ff14",
    ctaFrom: "#00ff41", ctaTo: "#008f11", ctaText: "#000",
    danger: "#ff0040", warn: "#ffe700",
    fontFamily: "'Courier New', 'Consolas', monospace",
  }, {
    bgTop: "#000000", bgMid: "#000000", bgBot: "#000000",
    glow: "rgba(0,255,65,0.14)", star: "0,255,65",
    grid: "rgba(0,255,65,0.10)", axis: "rgba(0,255,65,0.55)",
    trail: "0,255,65", trailCrash: "255,0,64", text: "#ff0040",
  }),

  white: make("white", "White", "☀️", {
    bg: "#f5f7f5", bg2: "#eef2ee", surface: "#ffffff", surface2: "#f3f6f3",
    border: "rgba(0,0,0,0.10)", text: "#0d1a10", textDim: "rgba(13,26,16,0.55)",
    accent: "#00aa55", accentSoft: "rgba(0,170,85,0.12)", accent2: "#cc8800",
    ctaFrom: "#00cc66", ctaTo: "#00aa55", ctaText: "#fff",
    danger: "#cc2233", warn: "#dd8800",
  }, {
    bgTop: "#ffffff", bgMid: "#f0f5f0", bgBot: "#e2eae2",
    glow: "rgba(0,170,85,0.14)", star: "100,140,110",
    grid: "rgba(0,80,40,0.08)", axis: "rgba(0,80,40,0.30)",
    trail: "0,170,85", trailCrash: "204,34,51", text: "#cc2233",
  }),
};

// White theme intentionally excluded — every page must remain dark.
export const THEME_LIST: UonoTheme[] = [
  THEMES.dark, THEMES.neon, THEMES.gold, THEMES.matrix,
];

interface ThemeStore {
  theme: UonoThemeKey;
  setTheme: (k: UonoThemeKey) => void;
}

export const useUonoThemeStore = create<ThemeStore>()(
  persist(
    (set) => ({
      theme: "dark",
      setTheme: (theme) => set({ theme }),
    }),
    { name: "uono-theme" },
  ),
);

/** Hook returning the active theme object + setter. Also applies CSS vars to <html>. */
export function useUonoTheme() {
  const rawKey = useUonoThemeStore((s) => s.theme);
  const setTheme = useUonoThemeStore((s) => s.setTheme);
  // Force-migrate any legacy "white" persisted value to dark — no light surfaces allowed.
  const key: UonoThemeKey = (rawKey === "white" ? "dark" : rawKey) as UonoThemeKey;
  if (rawKey === "white") {
    try { setTheme("dark"); } catch {}
  }
  const theme = THEMES[key] ?? THEMES.dark;
  return { theme, key, setTheme, themes: THEME_LIST };
}

/** Apply CSS vars + theme attribute to <html>. Call once at app root. */
export function applyUonoTheme(key: UonoThemeKey) {
  const t = THEMES[key] ?? THEMES.dark;
  const root = document.documentElement;
  root.setAttribute("data-uono-theme", t.key);
  for (const [k, v] of Object.entries(t.vars)) {
    root.style.setProperty(k, v);
  }
}
