"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Dialog } from "@/components/ui/sheet-dialog";
import { btn } from "@/components/ui";

export type ConfirmResult = { ok: boolean; error?: string; message?: string; redirectTo?: string };

/**
 * A button that asks for confirmation before running a server action (delete, archive, deactivate…).
 * `check` adds a tick box that must be ticked first (e.g. "I know this account still owes money").
 */
export function ConfirmButton({
  label,
  title,
  message,
  confirmLabel,
  run,
  variant = "outline",
  danger,
  check,
  reason,
  testId,
}: {
  label: string;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  /** Receives the typed reason when `reason` is set. */
  run: (reason: string) => Promise<ConfirmResult>;
  variant?: "primary" | "outline" | "danger";
  danger?: boolean;
  check?: string;
  /** Asks for a written reason (label shown above the box); confirming needs at least 3 letters. */
  reason?: string;
  testId?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [ticked, setTicked] = useState(false);
  const [why, setWhy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" data-testid={testId} onClick={() => (setOpen(true), setError(""), setTicked(false), setWhy(""))} className={btn(variant)}>
        {label}
      </button>
      {done && (
        <p role="status" className="mt-2 text-sm font-semibold text-emerald-700">
          {done}
        </p>
      )}
      {open && (
        <Dialog title={title} onClose={() => !pending && setOpen(false)}>
          <div className="space-y-2 text-sm text-ink">{message}</div>
          {check && (
            <label className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">
              <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} className="mt-0.5 size-5" />
              {check}
            </label>
          )}
          {reason && (
            <label className="mt-3 block text-sm font-semibold">
              {reason}
              <textarea value={why} onChange={(e) => setWhy(e.target.value)} maxLength={200} rows={2} data-testid="confirm-reason" className="mt-1 block w-full rounded-lg border border-line bg-white px-3 py-2 text-sm font-normal" />
            </label>
          )}
          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
              {error}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} disabled={pending} className={btn("outline")}>
              Keep
            </button>
            <button
              type="button"
              disabled={pending || (!!check && !ticked) || (!!reason && why.trim().length < 3)}
              className={btn(danger ? "danger" : "primary")}
              onClick={() =>
                start(async () => {
                  const r = await run(why.trim());
                  if (!r.ok) return setError(r.error ?? "Could not save.");
                  setOpen(false);
                  setDone(r.message ?? "");
                  if (r.redirectTo) router.push(r.redirectTo);
                  else router.refresh();
                })
              }
            >
              {pending ? "Please wait…" : confirmLabel}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
