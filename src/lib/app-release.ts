/**
 * Downloadable apps (client-safe). Both apps open the same live POS (https://pos.hassanfishstore.com):
 * same server, database and logins as the browser, so data is always in sync.
 * When a new build is published: put the file in public/downloads/, update the entries below
 * (and android/twa/app/build.gradle for Android). See docs/ANDROID_APP.md and docs/WINDOWS_APP.md.
 */

export const ANDROID_PACKAGE = "com.hassanfishstore.pos";
/** SHA-256 of the key that signs the published APK (public; used by /.well-known/assetlinks.json). */
export const ANDROID_SIGNING_SHA256 = "17:55:05:B9:9C:2C:97:36:3C:BA:75:EE:E9:A2:1A:DB:6B:B9:76:38:5F:34:03:E7:F1:75:21:A2:7F:35:94:28";

export type AppBuild = {
  platform: "android" | "windows";
  title: string;
  version: string;
  versionCode?: number;
  released: string; // YYYY-MM-DD
  file: string; // path under /public
  size: number; // bytes
  sha256: string;
  requires: string;
};

export const APP_BUILDS: AppBuild[] = [
  {
    platform: "android",
    title: "Android app (APK)",
    version: "1.2.0",
    versionCode: 3,
    released: "2026-12-05",
    file: "/downloads/HFS-POS-1.2.0.apk",
    size: 547776,
    sha256: "9930400f6dc9eaf8af582af3cf78e297a14cdd0d70d8cfe16e7c4b59bc570714",
    requires: "Android 5.0 or newer with Google Chrome installed",
  },
  {
    platform: "windows",
    title: "Windows desktop app",
    version: "1.2.0",
    released: "2026-12-05",
    file: "/downloads/HFS-POS-Setup-1.2.0.exe",
    size: 286236,
    sha256: "e07266e1a13305833b8e8b72e8500c5f2a0c9d81b5f5b8e84a354914056272d1",
    requires: "Windows 10 or 11 with Microsoft Edge (built in) or Google Chrome",
  },
];

/** What changed, newest first. Shown on the Download App page. */
export const RELEASE_NOTES: { version: string; date: string; notes: string[] }[] = [
  {
    version: "1.2.0",
    date: "2026-12-05",
    notes: [
      "New mobile design: bottom tab bar (Billing, Delivery, Bills, Stock / Home, Sales, Delivery, Reports) and a full menu with every section.",
      "Tables become easy-to-read cards on phones; filters fold away; bigger touch buttons; no sideways scrolling.",
      "Till: always-visible bill bar, bigger Print bill / Deliver order buttons, works in portrait and landscape.",
      "Android: white navigation bar to match the app. Existing installs also get the new screens automatically.",
    ],
  },
  {
    version: "1.1.0",
    date: "2026-12-05",
    notes: [
      "First downloadable apps: Android APK and Windows desktop installer.",
      "Includes everything in the web POS: billing, delivery orders, branch stock, reports, invoice editing, data & backup.",
      "Direct thermal printing: Bluetooth (Android) and USB / system printer (Windows), with an optional no-dialog print mode on Windows.",
    ],
  },
];

/** Mirror: the same files in the public GitHub repository. */
export const GITHUB_MIRROR = "https://github.com/mdobindustry/hassanfish-pos/tree/main/public/downloads";
