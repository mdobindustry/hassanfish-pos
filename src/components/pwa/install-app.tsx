"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

// The install event can fire before React mounts; keep it at module level.
let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** "Install app" button: Chrome/Edge/Android use the browser prompt; iPhone/iPad get short instructions. Hidden once installed. */
export function InstallApp({ className = "" }: { className?: string }) {
  const canPrompt = useSyncExternalStore(subscribe, () => deferred !== null, () => false);
  const [env, setEnv] = useState<{ standalone: boolean; ios: boolean } | null>(null);
  const [showIos, setShowIos] = useState(false);
  useEffect(() => {
    // Display mode and platform are only known in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEnv({ standalone: isStandalone(), ios: isIos() });
  }, []);
  if (!env || env.standalone || (!canPrompt && !env.ios)) return null;

  return (
    <>
      <button
        type="button"
        className={className || "rounded-lg bg-white/10 px-2.5 py-1.5 text-sm font-semibold text-white hover:bg-white/20"}
        onClick={async () => {
          if (deferred) {
            await deferred.prompt();
            await deferred.userChoice;
            deferred = null;
            listeners.forEach((l) => l());
          } else setShowIos(true);
        }}
      >
        Install app
      </button>
      {showIos && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/50 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && setShowIos(false)}>
          <div role="dialog" aria-modal="true" aria-label="Install on iPhone" className="w-full max-w-sm rounded-t-2xl bg-white p-5 text-ink shadow-2xl sm:rounded-2xl">
            <p className="text-lg font-bold text-navy-900">Install HFS POS on iPhone / iPad</p>
            <ol className="mt-3 list-decimal space-y-2 ps-5 text-sm">
              <li>Open this page in <strong>Safari</strong>.</li>
              <li>
                Tap the <strong>Share</strong> button{" "}
                <svg aria-hidden viewBox="0 0 24 24" width={16} height={16} className="inline align-text-bottom" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M12 3v12M8 7l4-4 4 4M5 12v8h14v-8" />
                </svg>
                .
              </li>
              <li>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
            </ol>
            <button type="button" onClick={() => setShowIos(false)} className="mt-4 h-11 w-full rounded-xl bg-navy-900 font-semibold text-white">
              OK
            </button>
          </div>
        </div>
      )}
    </>
  );
}
