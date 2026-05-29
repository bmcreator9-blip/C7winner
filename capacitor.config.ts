import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Production APK config.
 *
 * The `server.url` field is intentionally REMOVED so the APK ships the
 * bundled `dist/` (built with `npm run build`) and runs fully offline-
 * first. This is what makes the app feel native: no network round-trip
 * on launch, no remote HTML/JS/CSS to download on every cold start.
 *
 * If you ever need live hot-reload from the Lovable sandbox during
 * development, temporarily add:
 *
 *   server: {
 *     url: 'https://6b432218-8941-4132-b56a-f84fcdf1de92.lovableproject.com?forceHideBadge=true',
 *     cleartext: true,
 *     androidScheme: 'https',
 *   }
 *
 * …then DELETE that block again before generating the release AAB/APK.
 */
const config: CapacitorConfig = {
  appId: 'com.dreamx.casino',
  appName: 'DreamX Casino',
  webDir: 'dist',
  backgroundColor: '#020408',
  android: {
    allowMixedContent: false,
    backgroundColor: '#020408',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 500,
      backgroundColor: '#020408',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#020408',
      overlaysWebView: true,
    },
    Keyboard: {
      resize: 'body',
      style: 'dark',
    },
    Haptics: {},
  },
};

export default config;
