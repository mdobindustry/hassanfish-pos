"use client";

import { useRef } from "react";
import { logoutAction } from "@/features/auth/actions";
import { idbStore } from "@/features/offline/queue";
import { clearUserCaches } from "./pwa-register";

/**
 * Sign out: warns about sales not yet sent, then removes this user's offline copies (till page,
 * catalogue, unfinished bill) before ending the session. Unsent sales stay on the device and are
 * sent the next time the same user signs in.
 */
export function LogoutButton({ userId, className }: { userId: string; className: string }) {
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} action={logoutAction}>
      <button
        type="button"
        className={className}
        onClick={async () => {
          let pending = 0;
          try {
            pending = (await idbStore().all()).filter((s) => s.userId === userId).length;
          } catch {
            /* IndexedDB unavailable */
          }
          if (pending > 0 && !confirm(`${pending} sale(s) are not sent to the server yet.\n\nThey stay safely on this device and are sent the next time you sign in here. Sign out anyway?`)) return;
          await clearUserCaches();
          try {
            for (const k of Object.keys(localStorage)) if (k.startsWith(`hfs-pos:bill:${userId}:`)) localStorage.removeItem(k);
          } catch {
            /* storage blocked */
          }
          form.current?.requestSubmit();
        }}
      >
        Sign out
      </button>
    </form>
  );
}
