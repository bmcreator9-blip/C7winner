import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./styles/cinema.css";
import "./styles/immersive.css";
import "./styles/light-theme.css";
import "./styles/uono-game.css";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { HelmetProvider } from "react-helmet-async";
import { applyUonoTheme } from "@/lib/uonoTheme";
import { initNativeApp } from "@/lib/nativeApp";

// Stale-deploy recovery: if any module script (including vendor chunks like
// react-*.js) fails to load because index.html still points to old hashes,
// force a single hard reload so the browser pulls the fresh asset graph.
const CHUNK_RELOAD_KEY = "__lovable_chunk_reload__";
const CHUNK_RELOAD_WINDOW_MS = 60_000; // allow another recovery reload after 60s
const isChunkErr = (m: string) =>
  /Importing a module script failed|Failed to fetch dynamically imported module|Loading chunk \d+ failed|ChunkLoadError|error loading dynamically imported module/i.test(m);
const tryReload = async (msg: string) => {
  if (!isChunkErr(msg)) return;
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    if (last && Date.now() - last < CHUNK_RELOAD_WINDOW_MS) return;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
    // Best-effort: purge caches + service worker so we don't keep loading the stale graph
    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch { /* noop */ }
    // Cache-bust the document so the browser fetches a fresh index.html
    const url = new URL(window.location.href);
    url.searchParams.set("_r", String(Date.now()));
    window.location.replace(url.toString());
  } catch { /* noop */ }
};
window.addEventListener("error", (e) => { void tryReload(String(e?.message || "")); });
window.addEventListener("unhandledrejection", (e) => { void tryReload(String((e as any)?.reason?.message || (e as any)?.reason || "")); });

// Force dark UONO theme variables on <html> at boot — kills any white surface from older persisted state.
try {
  const persisted = JSON.parse(localStorage.getItem("uono-theme") || "{}");
  const k = persisted?.state?.theme;
  const safe = k && k !== "white" ? k : "dark";
  if (k === "white") localStorage.setItem("uono-theme", JSON.stringify({ state: { theme: "dark" }, version: persisted.version ?? 0 }));
  applyUonoTheme(safe);
} catch { applyUonoTheme("dark"); }

// Native APK shell — status bar, splash, edge-to-edge, no white flash.
initNativeApp();

// Inject Supabase preconnect/dns-prefetch hints matching the deployed backend.
try {
  const supaUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (supaUrl) {
    const pre = document.createElement("link");
    pre.rel = "preconnect"; pre.href = supaUrl; pre.crossOrigin = "";
    document.head.appendChild(pre);
    const dns = document.createElement("link");
    dns.rel = "dns-prefetch"; dns.href = supaUrl;
    document.head.appendChild(dns);
  }
} catch { /* noop */ }

const queryClient = new QueryClient();

createRoot(document.getElementById("root")!).render(
  <HelmetProvider>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </HelmetProvider>
);

// App mounted successfully — clear the one-shot reload guard so a future
// stale-deploy chunk error can trigger another recovery reload.
requestAnimationFrame(() => {
  try { sessionStorage.removeItem(CHUNK_RELOAD_KEY); } catch { /* noop */ }
});

