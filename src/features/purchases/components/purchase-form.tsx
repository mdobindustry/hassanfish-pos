"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { btn } from "@/components/ui";
import { formatRs } from "@/lib/calculations/money";
import { editPurchaseAction, recordPurchaseAction } from "../actions";
import { BULK_UNITS, BULK_UNIT_LABEL, BULK_UNIT_SHORT, bulkQty, purchaseTotals, toBase, baseUnitOf, unitsLike, type BulkUnitKey } from "../units";

export type PurchaseFormValues = { itemName: string; purchasedAt: string; supplier: string; quantity: string; unit: BulkUnitKey; rate: string; expenses: string; notes: string };

const field = "mt-1 block h-11 w-full rounded-lg border border-line bg-white px-3 text-base sm:h-10 sm:text-sm";
const num = (v: string) => (/^\d+(\.\d+)?$/.test(v.trim()) ? v.trim() : "0");

/** New bulk purchase, or a correction of one (with a reason). Totals are worked out as you type. */
export function PurchaseForm({
  items,
  suppliers,
  initial,
  edit,
  now,
}: {
  items: { id: string; name: string; unit: BulkUnitKey; available: string }[];
  suppliers: string[];
  initial?: Partial<PurchaseFormValues>;
  /** Editing an existing purchase. */
  edit?: { id: string; editCount: number; number: string; itemUnit: BulkUnitKey };
  /** Current PKT time as "YYYY-MM-DDTHH:mm" (from the server so the default is right). */
  now: string;
}) {
  const router = useRouter();
  const [v, setV] = useState<PurchaseFormValues>({ itemName: "", purchasedAt: now, supplier: "", quantity: "", unit: "MANN", rate: "", expenses: "", notes: "", ...initial });
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ text: string; error?: boolean; link?: string; dup?: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (patch: Partial<PurchaseFormValues>) => setV((x) => ({ ...x, ...patch }));

  const known = items.find((i) => i.name.toLowerCase() === v.itemName.trim().toLowerCase());
  const family = edit?.itemUnit ?? known?.unit;
  const units = family ? unitsLike(family) : [...BULK_UNITS];
  const totals = useMemo(() => purchaseTotals(num(v.quantity), num(v.rate), num(v.expenses)), [v.quantity, v.rate, v.expenses]);
  const base = toBase(num(v.quantity), v.unit);

  const submit = (confirmDuplicate = false) =>
    start(async () => {
      setMsg(null);
      setErrors({});
      const payload = { purchasedAt: v.purchasedAt, supplier: v.supplier, quantity: v.quantity, unit: v.unit, rate: v.rate, expenses: v.expenses.trim() || "0", notes: v.notes };
      let r;
      try {
        r = edit ? await editPurchaseAction(edit.id, { ...payload, editCount: edit.editCount, reason }) : await recordPurchaseAction({ ...payload, idempotencyKey: key, itemName: v.itemName, confirmDuplicate });
      } catch {
        setMsg({ text: "Not saved — no answer from the server. Check the internet and press Save again (it will not be saved twice).", error: true });
        return;
      }
      if (!r.ok) {
        setErrors(("fieldErrors" in r && (r.fieldErrors as Record<string, string>)) || {});
        setMsg({ text: r.error, error: true, dup: "duplicateOf" in r ? (r.duplicateOf as string | undefined) : undefined });
        return;
      }
      if (edit) {
        router.push(`/admin/purchases/${edit.id}?saved=1`);
        router.refresh();
        return;
      }
      const saved = r as unknown as { id: string; number: string; duplicate?: boolean };
      setMsg({ text: `${saved.number} saved${saved.duplicate ? " (already saved before — not added twice)" : ""}: ${v.quantity} ${BULK_UNIT_SHORT[v.unit]} of ${v.itemName.trim()}, total ${formatRs(totals.grandTotal)}.`, link: `/admin/purchases/${saved.id}` });
      setV((x) => ({ ...x, quantity: "", rate: "", expenses: "", notes: "" }));
      setKey(crypto.randomUUID());
      router.refresh();
    });

  const err = (k: string) => errors[k] && <span className="mt-1 block text-xs font-semibold text-brand-red">{errors[k]}</span>;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-4"
      data-testid="purchase-form"
    >
      <div className="grid gap-4 rounded-2xl border border-line bg-white p-4 sm:grid-cols-2">
        <label className="text-sm font-semibold sm:col-span-2">
          Item <span className="text-brand-red">*</span>
          {edit ? (
            <input value={v.itemName} disabled className={`${field} bg-offwhite`} />
          ) : (
            <input value={v.itemName} onChange={(e) => set({ itemName: e.target.value })} list="raw-items" required maxLength={80} placeholder="e.g. Rohu (whole), Prawns, Ice" className={field} name="itemName" />
          )}
          <datalist id="raw-items">
            {items.map((i) => (
              <option key={i.id} value={i.name} />
            ))}
          </datalist>
          <span className="mt-1 block text-xs font-normal text-muted">
            {edit ? "To change the item, cancel this purchase and record it again." : known ? `Existing item — in raw stock now: ${bulkQty(known.available, baseUnitOf(known.unit))}` : v.itemName.trim() ? "New item — it will be added to raw stock." : "Pick an existing item or type a new name."}
          </span>
          {err("itemName")}
        </label>
        <label className="text-sm font-semibold">
          Date & time
          <input type="datetime-local" value={v.purchasedAt} max={now} onChange={(e) => set({ purchasedAt: e.target.value })} className={field} name="purchasedAt" />
          {err("purchasedAt")}
        </label>
        <label className="text-sm font-semibold">
          Supplier / Mandi <span className="font-normal text-muted">(optional)</span>
          <input value={v.supplier} onChange={(e) => set({ supplier: e.target.value })} list="suppliers" maxLength={120} className={field} name="supplier" />
          <datalist id="suppliers">
            {suppliers.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="text-sm font-semibold">
            Quantity <span className="text-brand-red">*</span>
            <input value={v.quantity} onChange={(e) => set({ quantity: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" required placeholder="30" className={`${field} text-end font-bold tabular-nums`} name="quantity" />
            {err("quantity")}
          </label>
          <label className="text-sm font-semibold">
            Unit
            <select value={v.unit} onChange={(e) => set({ unit: e.target.value as BulkUnitKey })} className={field} name="unit">
              {units.map((u) => (
                <option key={u} value={u}>
                  {BULK_UNIT_LABEL[u]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="text-sm font-semibold">
          Rate per {BULK_UNIT_SHORT[v.unit]} (Rs) <span className="text-brand-red">*</span>
          <input value={v.rate} onChange={(e) => set({ rate: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" required placeholder="8000" className={`${field} text-end font-bold tabular-nums`} name="rate" />
          {err("rate")}
        </label>
        <label className="text-sm font-semibold">
          Additional expenses (Rs) <span className="font-normal text-muted">(transport, labour, ice…)</span>
          <input value={v.expenses} onChange={(e) => set({ expenses: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" placeholder="0" className={`${field} text-end tabular-nums`} name="expenses" />
          {err("expenses")}
        </label>
        <label className="text-sm font-semibold">
          Notes <span className="font-normal text-muted">(optional)</span>
          <input value={v.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={500} className={field} name="notes" />
        </label>
        {edit && (
          <label className="text-sm font-semibold sm:col-span-2">
            Reason for the correction <span className="text-brand-red">*</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={200} placeholder="e.g. weighed again at the shop, rate typed wrong" className={field} name="reason" />
            {err("reason")}
          </label>
        )}
      </div>

      <div className="rounded-2xl border border-navy-700/20 bg-navy-100/30 p-4" data-testid="purchase-totals">
        <dl className="grid grid-cols-2 gap-y-1 text-sm sm:grid-cols-4">
          <dt className="text-muted">Quantity</dt>
          <dd className="text-end font-semibold sm:text-start">
            {bulkQty(num(v.quantity), v.unit)}
            {v.unit !== baseUnitOf(v.unit) && <span className="text-muted"> = {bulkQty(base, baseUnitOf(v.unit))}</span>}
          </dd>
          <dt className="text-muted">Subtotal</dt>
          <dd className="text-end font-semibold tabular-nums sm:text-start">{formatRs(totals.subtotal)}</dd>
          <dt className="text-muted">Expenses</dt>
          <dd className="text-end tabular-nums sm:text-start">{formatRs(num(v.expenses))}</dd>
          <dt className="font-bold">Grand total</dt>
          <dd className="text-end text-lg font-extrabold tabular-nums sm:text-start" data-testid="grand-total">
            {formatRs(totals.grandTotal)}
          </dd>
        </dl>
      </div>

      {msg && (
        <div role={msg.error ? "alert" : "status"} className={`rounded-lg px-4 py-3 text-sm font-semibold ${msg.error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
          {msg.text}{" "}
          {msg.link && (
            <Link href={msg.link} className="underline">
              Open
            </Link>
          )}
          {msg.dup && (
            <span className="mt-2 flex flex-wrap gap-2">
              <Link href={`/admin/purchases/${msg.dup}`} className={btn("outline")}>
                See the earlier one
              </Link>
              <button type="button" onClick={() => submit(true)} disabled={pending} className={btn("primary")} data-testid="save-anyway">
                Yes, save as a new purchase
              </button>
            </span>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={btn("primary", "min-w-40")} data-testid="save-purchase">
          {pending ? "Saving…" : edit ? "Save correction" : "Save purchase"}
        </button>
        <Link href={edit ? `/admin/purchases/${edit.id}` : "/admin/purchases"} className={btn("outline")}>
          {edit ? "Cancel" : "Back"}
        </Link>
      </div>
    </form>
  );
}
