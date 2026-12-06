/**
 * Service worker, served from /sw.js with the build version baked in (a new deploy = a new worker,
 * which the app then offers as "New version available – Reload").
 *
 * What is cached (nothing else is touched, so admin pages, sign-in and APIs are never stored):
 *  - /_next/static/*, /icons/*, /logo.webp, manifest   → cache-first (immutable build files)
 *  - the till page /pos (navigation)                    → network-first, cached copy when offline or after 4 s
 *  - /api/pos/catalog (products/prices of the branch)   → network-first, cached copy when offline or after 5 s
 *  - /offline                                           → shown for other pages while offline
 * Signed-in data (till page, catalogue) is deleted on sign-out and on the sign-in page.
 */
export const dynamic = "force-static";

const VERSION = process.env.APP_VERSION ?? "dev";

const source = `
const VERSION = ${JSON.stringify(VERSION)};
const STATIC = "hfs-static-" + VERSION;
const USER = "hfs-user"; // signed-in data: till page + catalogue
const SHELL = ["/offline", "/logo.webp", "/logo-small.webp", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(SHELL)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("hfs-static-") && k !== STATIC).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  const msg = event.data || {};
  if (msg.type === "SKIP_WAITING") self.skipWaiting();
  if (msg.type === "CLEAR_USER_DATA") event.waitUntil(caches.delete(USER));
  if (msg.type === "CACHE_URLS" && Array.isArray(msg.urls)) {
    const urls = msg.urls.filter((u) => { try { const p = new URL(u, self.location.origin); return p.origin === self.location.origin && isStatic(p.pathname); } catch { return false; } });
    event.waitUntil(caches.open(STATIC).then((c) => Promise.all(urls.map((u) => c.match(u).then((hit) => hit || c.add(u).catch(() => {}))))));
  }
});

function isStatic(path) {
  return path.startsWith("/_next/static/") || path.startsWith("/icons/") || path === "/logo.webp" || path === "/logo-small.webp" || path === "/manifest.webmanifest";
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

// Network first; on a slow or weak connection (no answer within a few seconds) the cached copy is
// used so the till still opens fast. The network answer still refreshes the cache in the background.
async function networkFirst(request, key, waitMs) {
  const cache = await caches.open(USER);
  const network = fetch(request).then(async (res) => {
    // Only keep real pages/data: not redirects to /login, not errors.
    if (res.ok && !res.redirected) await cache.put(key, res.clone());
    else if (res.status === 401 || (res.redirected && new URL(res.url).pathname.startsWith("/login"))) await cache.delete(key);
    return res;
  });
  const cached = await cache.match(key);
  if (!cached) return network;
  const timer = new Promise((resolve) => setTimeout(() => resolve(null), waitMs));
  const first = await Promise.race([network.catch(() => null), timer]);
  return first || cached;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (isStatic(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (url.pathname === "/api/pos/catalog") {
    event.respondWith(networkFirst(request, "/api/pos/catalog", 5000));
    return;
  }
  if (request.mode === "navigate") {
    if (url.pathname === "/pos") {
      event.respondWith(networkFirst(request, "/pos", 4000).catch(() => caches.match("/offline")));
    } else {
      // Every other page goes to the network only; offline it shows the generic offline page.
      event.respondWith(fetch(request).catch(() => caches.match("/offline")));
    }
  }
});
`;

export function GET() {
  return new Response(source, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Service-Worker-Allowed": "/",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'",
    },
  });
}
