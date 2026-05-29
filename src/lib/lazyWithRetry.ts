import { lazy, type ComponentType } from "react";

/**
 * lazy() wrapper that recovers from stale chunk errors after a new deploy.
 * If a dynamic import fails (old index.js references a chunk hash that no
 * longer exists), we force a one-time hard reload so the browser fetches
 * the fresh index.html + asset graph.
 */
const RELOAD_KEY = "__lovable_chunk_reload__";

export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): ReturnType<typeof lazy<T>> {
  return lazy(async () => {
    try {
      const mod = await factory();
      sessionStorage.removeItem(RELOAD_KEY);
      return mod;
    } catch (err: any) {
      const msg = String(err?.message || err);
      const isChunkError =
        /Importing a module script failed|Failed to fetch dynamically imported module|Loading chunk \d+ failed|ChunkLoadError/i.test(
          msg,
        );
      if (isChunkError && !sessionStorage.getItem(RELOAD_KEY)) {
        sessionStorage.setItem(RELOAD_KEY, "1");
        window.location.reload();
        // Return a never-resolving promise while the page reloads.
        return new Promise(() => {}) as any;
      }
      throw err;
    }
  });
}
