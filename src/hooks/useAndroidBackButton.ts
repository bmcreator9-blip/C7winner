import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

const ROOT_PATHS = new Set(["/", "/dtx", "/login"]);

/**
 * Capacitor Android hardware back-button handler.
 *
 * Priority:
 *   1. If any Radix overlay is open (Dialog / AlertDialog / Sheet / Drawer /
 *      Popover / Dropdown), dispatch ESC on `document` so Radix's own
 *      `useEscapeKeydown` listener dismisses the top-most one.
 *   2. Otherwise navigate one step back in the SPA route stack.
 *   3. If we are at a root route (/, /dtx, /login), ask the OS to exit.
 *
 * Registered once per mount — current pathname is read from a ref so route
 * changes don't tear the listener down. No-op on web (dynamic import fails).
 */
export default function useAndroidBackButton() {
  const navigate = useNavigate();
  const location = useLocation();
  const pathRef = useRef(location.pathname);
  pathRef.current = location.pathname;

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      try {
        const { App } = await import("@capacitor/app");
        if (cancelled) return;

        const handle = await App.addListener("backButton", () => {
          const overlayOpen =
            document.querySelector('[role="dialog"][data-state="open"]') ||
            document.querySelector('[data-vaul-drawer][data-state="open"]') ||
            document.querySelector('[data-radix-popper-content-wrapper] [data-state="open"]');

          if (overlayOpen) {
            document.dispatchEvent(
              new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })
            );
            return;
          }

          if (ROOT_PATHS.has(pathRef.current)) {
            App.exitApp().catch(() => { /* web noop */ });
            return;
          }

          if (window.history.length > 1) navigate(-1);
          else navigate("/dtx");
        });

        cleanup = () => { handle.remove(); };
      } catch {
        // Not running inside Capacitor — ignore.
      }
    })();

    return () => { cancelled = true; cleanup?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
