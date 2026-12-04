"use client";

import { useState, useTransition } from "react";
import { savePickupLocationAction } from "@/features/delivery/actions";
import { currentLocationLink } from "./delivery-dialog";

/** Shop pickup point for riders: paste a share link, or take this device's position (stand in the shop). */
export function PickupLocationForm({ branchId, initial }: { branchId: string; initial: string }) {
  const [url, setUrl] = useState(initial);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const valid = /^https?:\/\/\S+$/.test(url);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await savePickupLocationAction(branchId, url);
          setMsg(r.ok ? { text: url ? "Saved. Riders get this link with every order." : "Location removed." } : { text: r.error, error: true });
        });
      }}
      className="space-y-3"
    >
      <label className="block text-sm font-semibold">
        Google Maps link of the shop
        <input value={url} onChange={(e) => setUrl(e.target.value.trim())} type="url" inputMode="url" placeholder="https://maps.app.goo.gl/…" className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base" />
      </label>
      <p className="text-xs text-muted">In Google Maps: find the shop → Share → Copy link, then paste it here. Or stand inside the shop and use the button below.</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <button
          type="button"
          disabled={pending}
          onClick={async () => {
            setMsg({ text: "Getting the location…" });
            try {
              setUrl(await currentLocationLink());
              setMsg({ text: "Location taken from this device. Check it with Open, then Save." });
            } catch (e) {
              setMsg({ text: e instanceof Error ? e.message : "Could not get the location.", error: true });
            }
          }}
          className="h-12 rounded-xl border border-line font-semibold text-navy-900"
        >
          Use my current location
        </button>
        {valid ? (
          <a href={url} target="_blank" rel="noopener noreferrer" className="grid h-12 place-items-center rounded-xl border border-line font-semibold text-navy-900">
            Open
          </a>
        ) : (
          <span />
        )}
        <button type="submit" disabled={pending || (!!url && !valid)} className="h-12 rounded-xl bg-navy-900 font-bold text-white disabled:opacity-50">
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
      {msg && <p role={msg.error ? "alert" : "status"} className={`text-sm ${msg.error ? "font-semibold text-brand-red" : "text-emerald-800"}`}>{msg.text}</p>}
    </form>
  );
}
