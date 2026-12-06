"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { btn } from "@/components/ui";
import { Dialog } from "@/components/ui/sheet-dialog";
import { adjustRawAction, returnPurchaseAction, saveRawItemAction } from "../actions";
import { BULK_UNIT_LABEL, BULK_UNITS, sameFamily, unitsLike, type BulkUnitKey } from "../units";

const field = "mt-1 block h-11 w-full rounded-lg border border-line bg-white px-3 text-base font-normal sm:h-10 sm:text-sm";

/** A button that opens a small form in a dialog; `onSave` returns an error text or null. */
function DialogForm({ label, title, testId, variant = "outline", children, onSave, saveLabel }: { label: string; title: string; testId: string; variant?: "outline" | "primary" | "danger"; children: ReactNode; onSave: () => Promise<string | null>; saveLabel: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" className={btn(variant)} onClick={() => (setOpen(true), setError(""))} data-testid={testId}>
        {label}
      </button>
      {open && (
        <Dialog title={title} onClose={() => !pending && setOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                let err: string | null;
                try {
                  err = await onSave();
                } catch {
                  err = "No answer from the server. Check the internet and try again.";
                }
                if (err) return setError(err);
                setOpen(false);
                router.refresh();
              });
            }}
            className="space-y-3"
          >
            {children}
            {error && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} disabled={pending} className={btn("outline")}>
                Close
              </button>
              <button type="submit" disabled={pending} className={btn("primary")}>
                {pending ? "Saving…" : saveLabel}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}

/** Return part of a purchase to the supplier. */
export function ReturnForm({ id, editCount, unit, maxQty }: { id: string; editCount: number; unit: BulkUnitKey; maxQty: string }) {
  const [qty, setQty] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  return (
    <DialogForm
      label="Return to supplier"
      title="Return to supplier"
      testId="return-purchase"
      saveLabel="Save return"
      onSave={async () => {
        const r = await returnPurchaseAction(id, { editCount, quantity: qty, amount: amount.trim() || "0", reason });
        return r.ok ? null : r.error;
      }}
    >
      <p className="text-sm text-muted">Up to {maxQty} {BULK_UNIT_LABEL[unit]} can be returned. Raw stock goes down by the returned amount.</p>
      <label className="block text-sm font-semibold">
        Quantity returned ({BULK_UNIT_LABEL[unit]})
        <input value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" required className={field} name="returnQty" />
      </label>
      <label className="block text-sm font-semibold">
        Money back from the supplier (Rs)
        <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="0" className={field} name="returnAmount" />
      </label>
      <label className="block text-sm font-semibold">
        Reason
        <input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={200} placeholder="e.g. bad quality, short weight" className={field} name="returnReason" />
      </label>
    </DialogForm>
  );
}

/** Spoilage / wastage / recount correction of an item's raw stock. */
export function AdjustForm({ itemId, unit }: { itemId: string; unit: BulkUnitKey }) {
  const [direction, setDirection] = useState<"remove" | "add">("remove");
  const [qty, setQty] = useState("");
  const [u, setU] = useState<BulkUnitKey>(unit);
  const [reason, setReason] = useState("");
  return (
    <DialogForm
      label="Correction / wastage"
      title="Correct raw stock"
      testId="adjust-raw"
      saveLabel="Save correction"
      onSave={async () => {
        const r = await adjustRawAction(itemId, { direction, quantity: qty, unit: u, reason });
        return r.ok ? null : r.error;
      }}
    >
      <div className="flex gap-2">
        {(["remove", "add"] as const).map((k) => (
          <label key={k} className={`flex flex-1 cursor-pointer items-center gap-2 rounded-lg border p-2 text-sm font-semibold ${direction === k ? "border-navy-700 bg-navy-100/40" : "border-line"}`}>
            <input type="radio" checked={direction === k} onChange={() => setDirection(k)} name="direction" />
            {k === "remove" ? "Remove (spoiled / short)" : "Add (found more)"}
          </label>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <label className="block text-sm font-semibold">
          Quantity
          <input value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" required className={field} name="adjustQty" />
        </label>
        <label className="block text-sm font-semibold">
          Unit
          <select value={u} onChange={(e) => setU(e.target.value as BulkUnitKey)} className={field}>
            {unitsLike(unit).map((x) => (
              <option key={x} value={x}>
                {BULK_UNIT_LABEL[x]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block text-sm font-semibold">
        Reason
        <input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={200} className={field} name="adjustReason" />
      </label>
    </DialogForm>
  );
}

/** Rename an item, change the unit it is shown in, or hide it. */
export function ItemEditForm({ id, name, unit, isActive }: { id: string; name: string; unit: BulkUnitKey; isActive: boolean }) {
  const [v, setV] = useState({ name, unit, isActive });
  return (
    <DialogForm
      label="Edit item"
      title="Edit raw item"
      testId="edit-raw-item"
      saveLabel="Save"
      onSave={async () => {
        const r = await saveRawItemAction(id, v);
        return r.ok ? null : r.error;
      }}
    >
      <label className="block text-sm font-semibold">
        Name
        <input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required maxLength={80} className={field} />
      </label>
      <label className="block text-sm font-semibold">
        Show stock in
        <select value={v.unit} onChange={(e) => setV({ ...v, unit: e.target.value as BulkUnitKey })} className={field}>
          {BULK_UNITS.filter((x) => sameFamily(x, unit)).map((x) => (
            <option key={x} value={x}>
              {BULK_UNIT_LABEL[x]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" checked={v.isActive} onChange={(e) => setV({ ...v, isActive: e.target.checked })} className="size-5" />
        Active (shown in lists)
      </label>
    </DialogForm>
  );
}
