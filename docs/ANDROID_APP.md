# Android app (APK) for branch phones

The app is a **Trusted Web Activity (TWA)**: a small Android wrapper that opens `https://pos.hassanfishstore.com` full-screen in Chrome's engine.
- Updates to the website reach the app immediately; no new APK is needed for normal changes.
- Offline billing works exactly as in the browser (service worker + IndexedDB).

Package id: `com.hassanfishstore.pos` · App name: **HFS POS** · Config: `android/twa-manifest.json`.

## A. Simplest: PWABuilder (no tools to install)
1. Make sure the PWA is live on `https://pos.hassanfishstore.com` (merge this PR first).
2. Open https://www.pwabuilder.com and enter `https://pos.hassanfishstore.com`. You may see a sign-in redirect; the manifest and service worker are still found.
3. Choose **Package for stores → Android → Generate**. Options:
   - Package ID `com.hassanfishstore.pos`
   - App name `HFS POS`
   - Launcher name `HFS POS`
   - Start URL `/pos`
   - Signing key: *Create new*
4. Download the zip. It contains:
   - the `.apk` (for side-loading) and `.aab` (for the Play Store)
   - the **signing key** and its passwords
   - an `assetlinks.json`
5. **Keep the signing key and passwords safe** (e.g. a password manager plus a USB stick in the office). If they are lost, the app can never be updated under the same name. **Never commit them to Git.**
6. Continue with **C. Remove the browser bar** below.

## B. Bubblewrap CLI (same result, reproducible)
Requirements: Node 18+, Java JDK 17 and the Android SDK. Bubblewrap offers to download both on first run.
```bash
npm i -g @bubblewrap/cli
cd android
bubblewrap init --manifest=https://pos.hassanfishstore.com/manifest.webmanifest   # or: answer the prompts using twa-manifest.json
bubblewrap build        # creates app-release-signed.apk and app-release-bundle.aab
```
- On the first `build`, Bubblewrap creates the keystore `android/hfs-pos-upload.keystore` (alias `hfs-pos`) and asks for two passwords. Store the keystore and both passwords outside Git. The `.gitignore` already blocks `*.keystore`, `*.jks`, `*.apk` and `*.aab`.
- For later versions: raise `appVersionCode` (and `appVersionName`) in `twa-manifest.json`, run `bubblewrap update`, then `bubblewrap build`.

## C. Remove the browser bar (Digital Asset Links)
Until the site lists the app's key fingerprint, the app shows a small URL bar at the top.
1. Get the **SHA-256 fingerprint** of the signing key:
   - Bubblewrap: `bubblewrap fingerprint list`, or `keytool -list -v -keystore android/hfs-pos-upload.keystore -alias hfs-pos` → line `SHA256: AA:BB:…`
   - PWABuilder: in `assetlinks.json` inside the downloaded zip.
   - **Play Store:** if Google signs the app, use Play Console → your app → *Test and release → App integrity → App signing* → "App signing key certificate" → SHA-256. Add the upload key's fingerprint as well.
2. In Vercel → project `hassanfish-pos` → Settings → Environment Variables, add:
   - `TWA_SHA256_FINGERPRINTS` = the fingerprint (several: separate with commas), Production. Then **Redeploy**.
3. Check `https://pos.hassanfishstore.com/.well-known/assetlinks.json`: it must show your fingerprint instead of `REPLACE_WITH_…`.
4. Close and reopen the app. The bar disappears; this can take a few minutes because Android caches the check.

## D. Install on branch phones (side-loading)
1. Copy the `.apk` to the phone (USB, Google Drive or WhatsApp to yourself) and tap it.
2. Android asks to allow installs from that app (Files/Drive/WhatsApp): **Allow**, then **Install**.
3. Open **HFS POS**, sign in with the branch cashier account, and set up the printer once (Printer button in the till).
4. Phones need **Chrome** installed and up to date, because the TWA uses Chrome's engine.

## E. Optional: Google Play
1. Create a Google Play developer account (one-time fee) at https://play.google.com/console.
2. Create the app, upload the `.aab`, and choose **Internal testing** (only invited staff e-mails can install), or a closed track.
3. Opt in to Play App Signing (default), then add Play's SHA-256 to `TWA_SHA256_FINGERPRINTS` (step C).
4. Fill in the required store listing and privacy forms. The app collects staff logins and sales data; there are no ads.

## Limits
- iPhone has no APK. Staff on iPhone use **Safari → Share → Add to Home Screen** (see `PWA_OFFLINE.md`).
- The first sign-in on a phone needs internet. After that, billing also works offline.
