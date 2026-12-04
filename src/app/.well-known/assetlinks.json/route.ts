/**
 * Digital Asset Links for the Android app (Trusted Web Activity). When this file lists the SHA-256
 * fingerprint of the app's signing key, the app opens the site full-screen without a browser bar.
 *
 * Set TWA_SHA256_FINGERPRINTS in Vercel (comma-separated, format AA:BB:…:FF) — no code change needed.
 * See docs/ANDROID_APP.md for where to get the fingerprint (your keystore, or Play Console → App signing).
 */
export const dynamic = "force-static";

const PACKAGE = "com.hassanfishstore.pos";
const PLACEHOLDER = "REPLACE_WITH_SHA256_FINGERPRINT_OF_YOUR_SIGNING_KEY";

export function GET() {
  const prints = (process.env.TWA_SHA256_FINGERPRINTS ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  const body = [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: PACKAGE, sha256_cert_fingerprints: prints.length ? prints : [PLACEHOLDER] },
    },
  ];
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
