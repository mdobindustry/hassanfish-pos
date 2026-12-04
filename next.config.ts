import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "same-origin" },
  // Camera: barcode scanning. Geolocation: "use my current location" for the shop pickup point.
  { key: "Permissions-Policy", value: "geolocation=(self), microphone=(), camera=(self)" },
  // Business software: never in search engines.
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];
if (process.env.VERCEL) securityHeaders.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Baked into /sw.js so every deploy produces a new service worker (→ "New version available").
  env: { APP_VERSION: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? `local-${Date.now()}` },
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
