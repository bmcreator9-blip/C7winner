# Android Native App (Capacitor)

This project is wrapped with [Capacitor](https://capacitorjs.com/) so you can ship the DreamX casino frontend as a native Android APK / AAB.

- **App ID**: `com.dreamx.casino`
- **App Name**: `DreamX`
- **Web build dir**: `dist`

> The web app is the source of truth. Capacitor just packages the built `dist/` into a native WebView shell.

---

## 1. One-time setup (on your local machine)

> Capacitor cannot build the native project inside Lovable's sandbox — you must export the repo to GitHub and run these locally.

1. Push to GitHub via **GitHub → Connect to GitHub** in Lovable, then `git clone` your repo.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Add the Android platform (creates the `android/` folder):
   ```bash
   npx cap add android
   ```
4. (Optional, after future pulls) refresh native deps:
   ```bash
   npx cap update android
   ```

You need **Android Studio** (with the Android SDK + Build Tools) and a JDK 17 installed.

---

## 2. Build the APK / AAB

Every time you change the web app:

```bash
# 1. Build the web bundle (vite -> dist/)
npm run build

# 2. Copy the bundle into the native project + sync plugins
npx cap sync android
# (equivalent to `npm run cap:build` which runs vite build && cap sync)

# 3. Open the native project in Android Studio
npm run cap:android
# (equivalent to `npx cap open android`)
```

In Android Studio:

1. Wait for Gradle sync to finish.
2. **Build → Generate Signed Bundle / APK…**
3. Choose **Android App Bundle (.aab)** for Play Store, or **APK** for direct install / sideload.
4. Create or select a keystore (keep this file + password safe — you'll need the same one for every future update).
5. Pick **release** variant → **Finish**.
6. The signed artifact lands in `android/app/release/`.

To run on a connected device or emulator instead:

```bash
npx cap run android
```

---

## 3. Hot-reload from the Lovable sandbox

`capacitor.config.ts` points `server.url` at the Lovable preview, so when you build a debug APK and install it on a phone it loads the **live** sandbox UI — no rebuild needed for UI tweaks.

**For a production AAB destined for the Play Store, REMOVE the `server` block from `capacitor.config.ts`** so the app ships the bundled `dist/` and works offline:

```ts
// production capacitor.config.ts
const config: CapacitorConfig = {
  appId: 'com.dreamx.casino',
  appName: 'DreamX',
  webDir: 'dist',
  android: { allowMixedContent: false },
  plugins: { /* … */ },
};
```

Then re-run `npm run cap:build` before generating the signed bundle.

---

## 4. Permissions

Capacitor seeds `android/app/src/main/AndroidManifest.xml` with `INTERNET` by default. After running `npx cap add android`, open that file and make sure both of these are present inside `<manifest>`:

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
```

Add more permissions only if you wire up additional Capacitor plugins (camera, push, etc.).

---

## 5. App icon & splash screen

After `npx cap add android`, replace the placeholder assets:

- **Icon** — put a 1024×1024 PNG at `resources/icon.png`
- **Splash** — put a 2732×2732 PNG (logo centered on `#1a0b3d`) at `resources/splash.png`

Then generate all density buckets with:

```bash
npm i -D @capacitor/assets
npx capacitor-assets generate --android
```

This rewrites `android/app/src/main/res/mipmap-*` (icon) and `drawable-*` (splash). The splash background color is already set to the brand purple `#1a0b3d` in `capacitor.config.ts`.

---

## 6. Useful references

- Capacitor Android docs: https://capacitorjs.com/docs/android
- Signing & publishing: https://capacitorjs.com/docs/android/deploying-to-google-play
- Lovable native-mobile guide: https://lovable.dev/blog/2025-03-25-using-lovable-with-capacitor-to-build-mobile-apps
