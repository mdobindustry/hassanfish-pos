import { ANDROID_PACKAGE, ANDROID_SIGNING_SHA256 } from "@/lib/app-release";

/**
 * Digital Asset Links for the Android app (Trusted Web Activity). When this file lists the SHA-256
 * fingerprint of the app's signing key, the app opens the site full-screen without a browser bar.
 *
 * The fingerprint of the key that signs the APK on the Download App page is built in (it is public, not a secret).
 * Extra keys (e.g. Play App Signing) can be added in Vercel: TWA_SHA256_FINGERPRINTS (comma-separated, AA:BB:…:FF).
 */
export const dynamic = "force-static";

export function GET() {
  const prints = (process.env.TWA_SHA256_FINGERPRINTS ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  const body = [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: [...new Set([ANDROID_SIGNING_SHA256, ...prints])] },
    },
  ];
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
