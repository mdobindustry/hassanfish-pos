# Android app (APK)

**Download:** https://pos.hassanfishstore.com/download → *Download for Android*. The stable link `/download/android` always points to the latest APK.

The app is a **Trusted Web Activity (TWA)**: a small Android app that opens `https://pos.hassanfishstore.com/pos` full-screen using Chrome's engine.
- It is the **same POS**: the same server, database and logins as the browser. Sales, stock, delivery orders and reports are always in sync between the app and the web.
- New POS features reach the app at once. A new APK is only needed when the app shell changes, e.g. a new icon or Android version.
- Offline billing, Bluetooth printing and the barcode camera work as in Chrome.

| | |
|---|---|
| Package id | `com.hassanfishstore.pos` |
| App name | HFS POS |
| Current version | 1.2.0 (versionCode 3) |
| Min. Android | 5.0 (API 21), with Google Chrome installed |
| Signing certificate SHA-256 | `17:55:05:B9:9C:2C:97:36:3C:BA:75:EE:E9:A2:1A:DB:6B:B9:76:38:5F:34:03:E7:F1:75:21:A2:7F:35:94:28` |

The site's `/.well-known/assetlinks.json` lists this fingerprint (`src/lib/app-release.ts`), so the app opens without a browser address bar.

## Installing on a phone
1. On the phone, open **pos.hassanfishstore.com/download** and tap **Download for Android**. You can also send the APK by WhatsApp or USB.
2. Open the file. Android asks to allow installs from Chrome, Files or WhatsApp: tap **Allow**, then **Install**.
3. Open **HFS POS** and sign in with the usual account.
4. In the till, tap **Printer** once to connect the Bluetooth printer.

The APK is not from the Play Store, so Play Protect may warn about an unknown app. Tap **Install anyway**.

## Building a new version
The project is in `android/twa/`: Gradle, Android Gradle Plugin 8.7 and `androidbrowserhelper`. Requirements: JDK 17 and the Android SDK (platform 35, build-tools 35).
1. Raise `appVersionCode` and `appVersionName` in `android/twa/app/build.gradle`.
2. Build:
```bash
cd android/twa
echo "sdk.dir=/path/to/android-sdk" > local.properties
HFS_KEYSTORE=/secure/hfs-pos-release.keystore HFS_KEYSTORE_PASSWORD=… HFS_KEY_PASSWORD=… ./gradlew assembleRelease
```
3. Copy `app/build/outputs/apk/release/app-release.apk` to `public/downloads/HFS-POS-<version>.apk`.
4. Update the size, SHA-256 and release notes in `src/lib/app-release.ts`, then deploy.

**Signing key:** the release keystore (`hfs-pos-release.keystore`, alias `hfs-pos`) and its password were handed to the owner. They are **not** in Git.
- Updates must be signed with the **same key**. Otherwise phones refuse to install them over the old app.
- Keep the key in two safe places, e.g. a password manager and a USB stick in the office.

## Optional: Google Play
1. Upload an `.aab`: `./gradlew bundleRelease`, using the same signing variables.
2. Use an **Internal testing** track for staff.
3. If Play App Signing is used, add Play's SHA-256 to `TWA_SHA256_FINGERPRINTS` in Vercel. It is added to `assetlinks.json` next to the built-in one.

## Limits
- There is no APK for iPhone. Use Safari → Share → **Add to Home Screen**.
- The first sign-in needs internet.
