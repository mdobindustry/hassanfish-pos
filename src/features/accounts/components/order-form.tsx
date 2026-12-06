"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { btn, Card } from "@/components/ui";
import { d, formatQty, formatRs, money } from "@/lib/calculations/money";
import { NEW_PAYMENT_METHODS, METHOD_LABEL } from "@/lib/payment-methods";
import { entryUnits, toBaseUnit } from "@/features/inventory/units";
import type { UnitKey } from "@/features/catalog/schema";
import { createAccountOrderAction, editAccountOrderAction } from "@/features/accounts/actions";

export type OrderItemOption = { key: string; productId: string; variantId: string | null; name: string; categoryId: string | null; unit: UnitKey; unitLabel: string; price: string | null; allowDecimal: boolean };

type Line = { key: string; productId: string; variantId: string | null; name: string; unit: UnitKey; unitLabel: string; allowDecimal: boolean; qty: string; entryUnit: string; price: string };

export type OrderFormProps = {
  account: { id: string; name: string };
  branches: { id: string; name: string }[];
  catalogs: Record<string, OrderItemOption[]>;
  categories: { id: string; name: string }[];
  today: string;
  canPay: boolean;
  initial: {
    branchId: string;
    orderDate: string;
    extraCharges: string;
    extraNote: string;
    notes: string;
    lines: Omit<Line, "entryUnit">[];
  };
  /** Present when correcting a saved order. */
  edit?: { orderId: string; editCount: number; status: "PENDING" | "FULFILLED"; branchName: string };
};

const decimalOk = (s: string) => /^\d+(\.\d+)?$/.test(s.trim());

export function OrderForm({ account, branches, catalogs, categories, today, canPay, initial, edit }: OrderFormProps) {
  const router = useRouter();
  const [key] = useState(() => crypto.randomUUID());
  const [branchId, setBranchId] = useState(initial.branchId || (branches.length === 1 ? branches[0].id : ""));
  const [orderDate, setOrderDate] = useState(initial.orderDate);
  const [fulfil, setFulfil] = useState(true);
  const [lines, setLines] = useState<Line[]>(() => initial.lines.map((l) => ({ ...l, entryUnit: entryUnits(l.unit, l.unitLabel)[0].key })));
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState<string>("");
  const [extra, setExtra] = useState(initial.extraCharges);
  const [extraNote, setExtraNote] = useState(initial.extraNote);
  const [notes, setNotes] = useState(initial.notes);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<(typeof NEW_PAYMENT_METHODS)[number]>("CASH");
  const [payRef, setPayRef] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const items = useMemo(() => catalogs[branchId] ?? [], [catalogs, branchId]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => (!cat || i.categoryId === cat) && (!q || i.name.toLowerCase().includes(q))).slice(0, 60);
  }, [items, search, cat]);

  const lineAmount = (l: Line) => {
    if (!decimalOk(l.qty) || !decimalOk(l.price)) return d(0);
    return money(toBaseUnit(l.qty, l.unit, l.entryUnit).times(l.price));
  };
  const subtotal = lines.reduce((s, l) => s.plus(lineAmount(l)), d(0));
  const extraAmt = decimalOk(extra) ? d(extra) : d(0);
  const total = subtotal.plus(extraAmt);

  function add(i: OrderItemOption) {
    setError("");
    setLines((ls) => {
      const at = ls.findIndex((l) => l.key === i.key);
      if (at >= 0) {
        const l = ls[at];
        if (l.allowDecimal) return ls; // weights: edit the quantity instead
        const next = [...ls];
        next[at] = { ...l, qty: String(Number(l.qty || 0) + 1) };
        return next;
      }
      return [...ls, { key: i.key, productId: i.productId, variantId: i.variantId, name: i.name, unit: i.unit, unitLabel: i.unitLabel, allowDecimal: i.allowDecimal, qty: "1", entryUnit: entryUnits(i.unit, i.unitLabel)[0].key, price: i.price ?? "" }];
    });
  }
  const update = (k: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)));

  function save() {
    setError("");
    if (!branchId) return setError("Choose the branch that supplies this order.");
    if (lines.length === 0) return setError("Add at least one item.");
    const out: { productId: string; variantId: string | null; quantity: string; unitPrice: string }[] = [];
    for (const l of lines) {
      if (!decimalOk(l.qty) || d(l.qty).lessThanOrEqualTo(0)) return setError(`Enter the quantity of ${l.name}.`);
      if (!decimalOk(l.price) || d(l.price).lessThanOrEqualTo(0)) return setError(`Enter the price of ${l.name}.`);
      const base = toBaseUnit(l.qty, l.unit, l.entryUnit);
      if (base.decimalPlaces() > 3) return setError(`${l.name}: quantity is too small or has too many decimals.`);
      if (!l.allowDecimal && !base.isInteger()) return setError(`${l.name} is sold in whole numbers.`);
      out.push({ productId: l.productId, variantId: l.variantId, quantity: base.toFixed(3), unitPrice: money(l.price).toFixed(2) });
    }
    if (!decimalOk(extra || "0")) return setError("Extra charges must be a number.");
    if (payAmount && (!decimalOk(payAmount) || d(payAmount).lessThanOrEqualTo(0))) return setError("Enter the payment amount, or leave it empty.");
    if (edit && reason.trim().length < 3) return setError("Say why the order is being changed.");
    start(async () => {
      if (edit) {
        const r = await editAccountOrderAction({ orderId: edit.orderId, editCount: edit.editCount, orderDate, items: out, extraCharges: money(extra || "0").toFixed(2), extraNote, notes, reason });
        if (!r.ok) return setError(r.error);
        router.push(`/admin/accounts/${account.id}/orders/${edit.orderId}?saved=edited`);
        router.refresh();
        return;
      }
      const r = await createAccountOrderAction({
        idempotencyKey: key,
        accountId: account.id,
        branchId,
        orderDate,
        fulfil,
        items: out,
        extraCharges: money(extra || "0").toFixed(2),
        extraNote,
        notes,
        payment: payAmount ? { amount: money(payAmount).toFixed(2), method: payMethod, reference: payRef } : null,
      });
      if (!r.ok) return setError(r.error);
      router.push(`/admin/accounts/${account.id}/orders/${r.id}?saved=${fulfil ? "delivered" : "pending"}`);
      router.refresh();
    });
  }

  const sel = "mt-1 h-11 w-full rounded-lg border border-line bg-white px-3 text-base text-ink sm:text-sm";
  const lbl = "block text-xs font-semibold text-muted";

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-5">
        <Card title="Order details">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={lbl}>
              Order date
              <input type="date" value={orderDate} max={today} onChange={(e) => setOrderDate(e.target.value)} className={sel} />
            </label>
            <label className={lbl}>
              Supplying branch (stock is taken from here)
              {edit ? (
                <input value={edit.branchName} readOnly className={`${sel} bg-offwhite`} />
              ) : (
                <select
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value);
                    setLines([]);
                  }}
                  className={sel}
                  data-testid="order-branch"
                >
                  <option value="">— Choose —</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
            </label>
            {!edit && (
              <fieldset className={lbl}>
                <legend>Delivery</legend>
                <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg border border-line p-1">
                  {[
                    { v: true, t: "Delivered now" },
                    { v: false, t: "Pending" },
                  ].map((o) => (
                    <button key={String(o.v)} type="button" role="radio" aria-checked={fulfil === o.v} onClick={() => setFulfil(o.v)} className="h-9 rounded-md text-sm font-semibold text-muted aria-checked:bg-navy-900 aria-checked:text-white">
                      {o.t}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
          {edit?.status === "FULFILLED" && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">This order was delivered. Only the difference in quantity is moved in the branch stock.</p>}
        </Card>

        <Card title="Add products" description={branchId ? undefined : "Choose the branch first; prices and products are per branch."}>
          {branchId && (
            <>
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search fish, prawns, cuts…" aria-label="Search products" className="h-11 w-full rounded-lg border border-line px-3 text-base sm:text-sm" />
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                {[{ id: "", name: "All" }, ...categories].map((c) => (
                  <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => setCat(c.id)} className="h-9 shrink-0 rounded-full border border-line px-4 text-sm font-semibold text-navy-900 aria-pressed:border-navy-900 aria-pressed:bg-navy-900 aria-pressed:text-white">
                    {c.name}
                  </button>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4" data-testid="order-products">
                {shown.map((i) => (
                  <button key={i.key} type="button" onClick={() => add(i)} className="min-h-16 rounded-xl border border-line bg-white p-2 text-start transition hover:border-navy-700 hover:bg-navy-100/40 active:scale-[.98]">
                    <span className="line-clamp-2 text-sm font-semibold text-ink">{i.name}</span>
                    <span className="mt-0.5 block text-xs text-muted">{i.price ? `${formatRs(i.price)} / ${i.unitLabel || "unit"}` : "Price on order"}</span>
                  </button>
                ))}
                {shown.length === 0 && <p className="col-span-full py-4 text-center text-sm text-muted">No products found.</p>}
              </div>
            </>
          )}
        </Card>
      </div>

      <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <Card title={`Order for ${account.name}`}>
          {lines.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">Tap products to add them.</p>
          ) : (
            <ul className="divide-y divide-line" data-testid="order-lines">
              {lines.map((l) => {
                const units = entryUnits(l.unit, l.unitLabel);
                return (
                  <li key={l.key} className="py-3">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-ink">{l.name}</span>
                      <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label={`Remove ${l.name}`} className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-red-50 hover:text-brand-red">
                        ✕
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                      <label className={lbl}>
                        Quantity
                        <span className="mt-1 flex">
                          <input value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" aria-label={`Quantity of ${l.name}`} className="h-10 w-full min-w-0 rounded-s-lg border border-line px-2 text-base tabular-nums sm:text-sm" />
                          {units.length > 1 ? (
                            <select value={l.entryUnit} onChange={(e) => update(l.key, { entryUnit: e.target.value })} aria-label={`Unit of ${l.name}`} className="h-10 rounded-e-lg border border-s-0 border-line bg-offwhite px-1 text-sm">
                              {units.map((u) => (
                                <option key={u.key} value={u.key}>
                                  {u.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="grid h-10 place-items-center rounded-e-lg border border-s-0 border-line bg-offwhite px-2 text-sm">{units[0].label}</span>
                          )}
                        </span>
                      </label>
                      <span className="pb-2.5 text-muted">×</span>
                      <label className={lbl}>
                        Rs per {l.unitLabel || "unit"}
                        <input value={l.price} onChange={(e) => update(l.key, { price: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" aria-label={`Price of ${l.name}`} className="mt-1 h-10 w-full rounded-lg border border-line px-2 text-base tabular-nums sm:text-sm" />
                      </label>
                    </div>
                    <p className="mt-1 text-end text-sm font-bold tabular-nums text-navy-900">
                      {l.entryUnit !== units[0].key && decimalOk(l.qty) && <span className="me-2 text-xs font-normal text-muted">= {formatQty(toBaseUnit(l.qty, l.unit, l.entryUnit).toFixed(3))} {l.unitLabel}</span>}
                      {formatRs(lineAmount(l).toFixed(2))}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
            <label className={lbl}>
              Extra charges (Rs)
              <input value={extra} onChange={(e) => setExtra(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="0" className={sel} />
            </label>
            <label className={lbl}>
              For
              <input value={extraNote} onChange={(e) => setExtraNote(e.target.value)} placeholder="Delivery, cleaning, ice…" className={sel} />
            </label>
          </div>
          <label className={`${lbl} mt-2`}>
            Notes
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className={sel} />
          </label>
          <dl className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted">Items total</dt>
              <dd className="tabular-nums">{formatRs(subtotal.toFixed(2))}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">Extra charges</dt>
              <dd className="tabular-nums">{formatRs(extraAmt.toFixed(2))}</dd>
            </div>
            <div className="flex justify-between text-lg font-extrabold text-navy-900">
              <dt>Final amount</dt>
              <dd className="tabular-nums" data-testid="order-total">
                {formatRs(total.toFixed(2))}
              </dd>
            </div>
          </dl>
        </Card>

        {!edit && canPay && (
          <Card title="Payment received now (optional)" description="Leave empty if the order is on credit.">
            <div className="grid grid-cols-2 gap-2">
              <label className={lbl}>
                Amount (Rs)
                <input value={payAmount} onChange={(e) => setPayAmount(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" aria-label="Payment amount" className={sel} />
              </label>
              <label className={lbl}>
                Method
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)} className={sel}>
                  {NEW_PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {METHOD_LABEL[m]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className={`${lbl} mt-2`}>
              Reference
              <input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Transaction ID, cheque no." className={sel} />
            </label>
            {payAmount && total.greaterThan(0) && <p className="mt-2 text-xs text-muted">{d(payAmount).greaterThanOrEqualTo(total) ? "Fully paid." : `On credit: ${formatRs(total.minus(payAmount).toFixed(2))}`}</p>}
          </Card>
        )}

        {edit && (
          <Card title="Reason for the change">
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer returned 2 kg" aria-label="Reason for the change" className={sel} />
          </Card>
        )}

        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
            {error}
          </p>
        )}
        <button type="button" onClick={save} disabled={pending} className={btn("primary", "h-14 w-full text-base")}>
          {pending ? "Saving…" : edit ? "Save changes" : fulfil ? "Save order (delivered)" : "Save as pending"}
        </button>
      </div>
    </div>
  );
}
