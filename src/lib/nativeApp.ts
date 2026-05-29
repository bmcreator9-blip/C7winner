/**
 * Native APK shell initialization.
 * Configures status bar, edge-to-edge, and prevents the "browser inside an APK" feel.
 * Safe no-op when running in a regular web browser.
 */
import { Capacitor } from "@capacitor/core";

const BRAND_BG = "#04100B";

export async function initNativeApp() {
  // Always apply web-only hardening
  applyWebHardening();

  if (!Capacitor.isNativePlatform()) return;

  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: BRAND_BG }).catch(() => {});
    await StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
  } catch {}

  try {
    const { SplashScreen } = await import("@capacitor/splash-screen");
    // Slight delay so first paint lands before hiding splash → no flash.
    setTimeout(() => SplashScreen.hide().catch(() => {}), 350);
  } catch {}
}

function applyWebHardening() {
  // Lock body background so cold starts never flash white.
  document.documentElement.style.background = BRAND_BG;
  document.body.style.background = BRAND_BG;
  // Force theme-color (also overrides whatever was set in index.html at runtime).
  let m = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
  if (!m) {
    m = document.createElement("meta");
    m.name = "theme-color";
    document.head.appendChild(m);
  }
  m.content = BRAND_BG;
}
