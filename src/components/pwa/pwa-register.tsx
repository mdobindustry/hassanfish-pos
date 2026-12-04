"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export const USER_CACHE = "hfs-user";
/** Set when the user taps "Reload" on the update banner; only then does a controller change reload the page. */
let reloadRequested = false;

/** Deletes signed-in data cached for offline use (till page + catalogue). */
export async function clearUserCaches() {
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_USER_DATA" });
    if ("caches" in window) await caches.delete(USER_CACHE);
  } catch {
    /* nothing cached */
  }
}

/**
 * Registers the service worker, warms the cache with the files this page already loaded, and shows
 * "New version available – Reload" when a new deploy's worker is waiting.
 */
export function PwaRegister() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (pathname === "/login") void clearUserCaches();
  }, [pathname]);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV === "development") return;
    let reg: ServiceWorkerRegistration | undefined;
    let reloading = false;
    const onController = () => {
      // The first install also changes the controller (clients.claim) — never reload for that.
      if (!reloadRequested || reloading) return;
      reloading = true;
      window.location.reload();
    };
    const track = (r: ServiceWorkerRegistration) => {
      if (r.waiting && navigator.serviceWorker.controller) setWaiting(r.waiting);
      r.addEventListener("updatefound", () => {
        const sw = r.installing;
        sw?.addEventListener("statechange", () => {
          if (sw.state === "installed" && navigator.serviceWorker.controller) setWaiting(sw);
        });
      });
    };
    const warm = () => {
      const urls = [
        ...performance.getEntriesByType("resource").map((e) => e.name),
        ...Array.from(document.querySelectorAll<HTMLScriptElement>("script[src]")).map((s) => s.src),
        ...Array.from(document.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet], link[as=style], link[as=font]")).map((l) => l.href),
      ];
      navigator.serviceWorker.controller?.postMessage({ type: "CACHE_URLS", urls });
    };
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((r) => {
        reg = r;
        track(r);
        return navigator.serviceWorker.ready;
      })
      .then(() => setTimeout(warm, 1500))
      .catch(() => {});
    navigator.serviceWorker.addEventListener("controllerchange", onController);
    // First install takes control without a reload; warm the cache then too.
    navigator.serviceWorker.addEventListener("controllerchange", warm, { once: true });
    const check = () => document.visibilityState === "visible" && reg?.update().catch(() => {});
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, 30 * 60 * 1000);
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onController);
      document.removeEventListener("visibilitychange", check);
      window.clearInterval(timer);
    };
  }, []);

  if (!waiting) return null;
  return (
    <div role="status" className="fixed inset-x-3 bottom-24 z-[60] mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl bg-navy-900 px-4 py-3 text-sm text-white shadow-2xl lg:bottom-4">
      <span>New version available</span>
      <button
        type="button"
        onClick={() => {
          reloadRequested = true;
          waiting.postMessage({ type: "SKIP_WAITING" });
        }}
        className="rounded-lg bg-brand-red px-4 py-2 font-bold"
      >
        Reload
      </button>
    </div>
  );
}
