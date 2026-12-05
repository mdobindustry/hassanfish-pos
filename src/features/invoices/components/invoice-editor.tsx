"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { computeBill, validQuantity } from "@/features/billing/calc";
import { d, formatRs, money, type RoundingRule } from "@/lib/calculations/money";
import { METHOD_LABEL, NEW_PAYMENT_METHODS, type PaymentMethodKey } from "@/lib/payment-methods";
import { collectAmount, PAY_MODE, PAY_MODES, type PayMode } from "@/features/delivery/fare";
import { SERVICE_LABEL, SERVICES } from "@/features/delivery/schema";
import { btn, inputClass } from "@/components/ui";
import { editDeliveryAction, editSaleAction } from "../actions";

export type EditLine = { key: string; itemId: string | null; productId: string | null; variantId: string | null; name: string; unit: string; quantity: string; unitPrice: string; openPrice: boolean; allowDecimal: boolean; stock?: string | null };
export type CatalogItem = { key: string; productId: string; variantId: string | null; name: string; code: string; unit: string; price: string | null; allowDecimal: boolean; stock: string | null };
type Pay = { method: PaymentMethodKey; amount: string; reference: string };
export type DeliveryFields = {
  payMode: PayMode;
  cashReceived: boolean;
  customer: Record<string, string>;
};

type Props = {
  kind: "sale" | "delivery";
  id: string;
  docNo: string;
  version: number;
  backHref: string;
  lines: EditLine[];
  discount: string;
  catalog: CatalogItem[];
  tax: { taxPercent: number; rounding: RoundingRule };
  payments?: Pay[];
  delivery?: DeliveryFields;
};

const small = "text-xs font-semibold text-muted";
const CUSTOMER_FIELDS: { k: string; label: string; wide?: boolean }[] = [
  { k: "customerName", label: "Customer name" },
  { k: "customerPhone", label: "Customer phone" },
  { k: "receiverPhone", label: "Receiver phone" },
  { k: "address", label: "Delivery address", wide: true },
  { k: "locationUrl", label: "Location link", wide: true },
  { k: "riderName", label: "Rider name" },
  { k: "riderPhone", label: "Rider phone" },
  { k: "riderVehicle", label: "Bike number" },
  { k: "pickupAddress", label: "Pickup address", wide: true },
  { k: "note", label: "Note", wide: true },
];

export function InvoiceEditor(p: Props) {
  const router = useRouter();
  const [lines, setLines] = useState<EditLine[]>(p.lines);
  const [discount, setDiscount] = useState(p.discount);
  const [payments, setPayments] = useState<Pay[]>(p.payments ?? []);
  const [del, setDel] = useState<DeliveryFields | undefined>(p.delivery);
  const [reason, setReason] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const valid = lines.every((l) => validQuantity(l.quantity, l.allowDecimal) && (!l.openPrice || /^\d+(\.\d{1,2})?$/.test(l.unitPrice)));
  const totals = useMemo(() => {
    if (!valid || !/^\d{0,9}(\.\d{0,2})?$/.test(discount)) return null;
    const ls = lines.map((l) => ({ quantity: validQuantity(l.quantity, l.allowDecimal) ?? "0", unitPrice: l.unitPrice || "0" }));
    return computeBill(ls, d(discount || "0").greaterThan(0) ? { type: "AMOUNT", value: discount } : null, p.tax);
  }, [lines, discount, valid, p.tax]);
  const paid = payments.reduce((s, x) => s.plus(/^\d+(\.\d{1,2})?$/.test(x.amount) ? d(x.amount) : 0), d(0));
  const fare = del ? (/^\d{1,5}(\.\d{1,2})?$/.test(del.customer.deliveryFare ?? "") ? d(del.customer.deliveryFare) : d(0)) : d(0);

  const matches = search.trim().length < 1 ? [] : p.catalog.filter((c) => `${c.name} ${c.code}`.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 8);
  const setLine = (key: string, patch: Partial<EditLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const add = (c: CatalogItem) => {
    setLines((ls) => [...ls, { key: `new-${c.key}-${Date.now()}`, itemId: null, productId: c.productId, variantId: c.variantId, name: c.name, unit: c.unit, quantity: "1", unitPrice: c.price ?? "", openPrice: c.price === null, allowDecimal: c.allowDecimal, stock: c.stock }]);
    setSearch("");
  };

  const save = () => {
    setError(null);
    setFieldErrors({});
    const body = {
      version: p.version,
      reason,
      discount: discount || "0",
      lines: lines.map((l) => ({ itemId: l.itemId, productId: l.productId, variantId: l.variantId, quantity: l.quantity, openPrice: l.itemId === null && l.openPrice ? l.unitPrice : null })),
    };
    start(async () => {
      const res =
        p.kind === "sale"
          ? await editSaleAction(p.id, { ...body, payments: payments.map((x) => ({ method: x.method, amount: x.amount, reference: x.reference || undefined })) })
          : await editDeliveryAction(p.id, { ...body, payMode: del!.payMode, cashReceived: del!.cashReceived, customer: del!.customer });
      if (!res.ok) {
        setError(res.error);
        if ("fieldErrors" in res && res.fieldErrors) setFieldErrors(res.fieldErrors as Record<string, string>);
        return;
      }
      router.push(`${p.backHref}?edited=${res.editNo}`);
      router.refresh();
    });
  };

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-line bg-white p-4" aria-labelledby="items-h">
        <h2 id="items-h" className="mb-3 font-bold text-navy-900">Items</h2>
        <div className="rtable-wrap overflow-x-auto">
          <table className="rtable rtable-plain w-full min-w-[540px] text-sm">
            <thead className="text-left text-xs text-muted uppercase">
              <tr>
                <th className="py-2 pr-2">Item</th>
                <th className="py-2 pr-2">Price</th>
                <th className="py-2 pr-2">Quantity</th>
                <th className="py-2 pr-2 text-right">Amount</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const q = validQuantity(l.quantity, l.allowDecimal);
                return (
                  <tr key={l.key} className="border-t border-line" data-testid="edit-line">
                    <td className="py-2 pr-2">
                      <span className="font-semibold text-navy-900">{l.name}</span>
                      {!l.itemId && <span className="ml-2 rounded bg-navy-100 px-1.5 py-0.5 text-[11px] font-semibold text-navy-900">new</span>}
                      {l.stock != null && <span className="block text-xs text-muted">In stock: {l.stock} {l.unit}</span>}
                    </td>
                    <td className="py-2 pr-2">
                      {l.itemId === null && l.openPrice ? (
                        <input aria-label={`Price of ${l.name}`} inputMode="decimal" value={l.unitPrice} onChange={(e) => setLine(l.key, { unitPrice: e.target.value })} className={`${inputClass} max-w-24`} />
                      ) : (
                        formatRs(l.unitPrice)
                      )}
                    </td>
                    <td className="py-2 pr-2">
                      <span className="flex items-center gap-1">
                        <input aria-label={`Quantity of ${l.name}`} aria-invalid={!q} inputMode="decimal" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} className={`${inputClass} max-w-24`} />
                        <span className="text-xs text-muted">{l.unit}</span>
                      </span>
                    </td>
                    <td className="py-2 pr-2 text-right font-semibold tabular-nums">{totals ? formatRs(totals.lineTotals[i]) : "—"}</td>
                    <td className="py-2 text-right">
                      <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} disabled={lines.length === 1} className="rounded-lg px-2 py-1 text-xs font-semibold text-brand-red hover:bg-brand-red/10 disabled:opacity-40" aria-label={`Remove ${l.name}`}>
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="relative mt-3">
          <label className={small}>
            Add an item
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or code" className={`${inputClass} mt-1`} />
          </label>
          {matches.length > 0 && (
            <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-line bg-white shadow-lg" role="listbox" aria-label="Matching items">
              {matches.map((c) => (
                <li key={c.key}>
                  <button type="button" role="option" aria-selected="false" onClick={() => add(c)} className="flex w-full justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-navy-100">
                    <span>
                      <span className="font-semibold">{c.name}</span> <span className="text-xs text-muted">{c.code}</span>
                    </span>
                    <span className="text-xs text-muted">{c.price ? `${formatRs(c.price)} / ${c.unit}` : "open price"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {del && (
        <section className="rounded-2xl border border-line bg-white p-4" aria-labelledby="cust-h">
          <h2 id="cust-h" className="mb-3 font-bold text-navy-900">Customer & delivery</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {CUSTOMER_FIELDS.map((f) => (
              <label key={f.k} className={`${small} ${f.wide ? "sm:col-span-2" : ""}`}>
                {f.label}
                <input value={del.customer[f.k] ?? ""} aria-invalid={!!fieldErrors[f.k]} onChange={(e) => setDel({ ...del, customer: { ...del.customer, [f.k]: e.target.value } })} className={`${inputClass} mt-1`} />
                {fieldErrors[f.k] && <span className="mt-1 block text-brand-red">{fieldErrors[f.k]}</span>}
              </label>
            ))}
            <label className={small}>
              Service
              <select value={del.customer.service} onChange={(e) => setDel({ ...del, customer: { ...del.customer, service: e.target.value } })} className={`${inputClass} mt-1`}>
                {SERVICES.map((s) => (
                  <option key={s} value={s}>{SERVICE_LABEL[s]}</option>
                ))}
              </select>
            </label>
            {del.customer.service === "OTHER" && (
              <label className={small}>
                Service name
                <input value={del.customer.serviceOther ?? ""} onChange={(e) => setDel({ ...del, customer: { ...del.customer, serviceOther: e.target.value } })} className={`${inputClass} mt-1`} />
              </label>
            )}
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-line bg-white p-4" aria-labelledby="pay-h">
        <h2 id="pay-h" className="mb-3 font-bold text-navy-900">Discount & payment</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={small}>
            Discount (Rs)
            <input value={discount} onChange={(e) => setDiscount(e.target.value)} inputMode="decimal" className={`${inputClass} mt-1`} />
          </label>
          {del && (
            <label className={small}>
              Delivery fare (Rs)
              <input value={del.customer.deliveryFare ?? ""} aria-invalid={!!fieldErrors.deliveryFare} onChange={(e) => setDel({ ...del, customer: { ...del.customer, deliveryFare: e.target.value } })} inputMode="decimal" className={`${inputClass} mt-1`} />
            </label>
          )}
        </div>

        {del ? (
          <fieldset className="mt-3">
            <legend className={small}>How the customer pays</legend>
            <div className="mt-1 grid gap-2 sm:grid-cols-3">
              {PAY_MODES.map((m) => (
                <label key={m} className={`cursor-pointer rounded-lg border px-3 py-2 text-sm ${del.payMode === m ? "border-navy-900 bg-navy-100" : "border-line"}`}>
                  <input type="radio" name="payMode" className="sr-only" checked={del.payMode === m} onChange={() => setDel({ ...del, payMode: m, cashReceived: m === "COD" ? del.cashReceived : false })} />
                  <span className="font-semibold">{PAY_MODE[m].label}</span>
                  <span className="block text-xs text-muted">{PAY_MODE[m].hint}</span>
                </label>
              ))}
            </div>
            {del.payMode === "COD" && (
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={del.cashReceived} onChange={(e) => setDel({ ...del, cashReceived: e.target.checked })} /> Rider has handed over the cash
              </label>
            )}
          </fieldset>
        ) : (
          <div className="mt-3 space-y-2">
            {payments.map((x, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2" data-testid="edit-payment">
                <label className={small}>
                  Method
                  <select value={x.method} onChange={(e) => setPayments(payments.map((y, j) => (j === i ? { ...y, method: e.target.value as PaymentMethodKey } : y)))} className={`${inputClass} mt-1 max-w-40`}>
                    {(NEW_PAYMENT_METHODS as readonly PaymentMethodKey[]).concat(NEW_PAYMENT_METHODS.includes(x.method as never) ? [] : [x.method]).map((m) => (
                      <option key={m} value={m}>{METHOD_LABEL[m]}</option>
                    ))}
                  </select>
                </label>
                <label className={small}>
                  Amount
                  <input value={x.amount} inputMode="decimal" aria-label={`Payment ${i + 1} amount`} onChange={(e) => setPayments(payments.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)))} className={`${inputClass} mt-1 max-w-32`} />
                </label>
                <label className={small}>
                  Reference
                  <input value={x.reference} onChange={(e) => setPayments(payments.map((y, j) => (j === i ? { ...y, reference: e.target.value } : y)))} className={`${inputClass} mt-1 max-w-40`} />
                </label>
                {payments.length > 1 && (
                  <button type="button" className={btn("ghost", "h-9")} onClick={() => setPayments(payments.filter((_, j) => j !== i))}>
                    Remove
                  </button>
                )}
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btn("outline", "h-9")} onClick={() => setPayments([...payments, { method: "CASH", amount: "", reference: "" }])}>
                Add payment
              </button>
              {totals && (
                <button type="button" className={btn("outline", "h-9")} onClick={() => setPayments([{ method: payments[0]?.method ?? "CASH", amount: totals.grandTotal.toFixed(2), reference: payments[0]?.reference ?? "" }])}>
                  Paid exactly {formatRs(totals.grandTotal)}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-navy-900/20 bg-white p-4" aria-labelledby="sum-h">
        <h2 id="sum-h" className="mb-2 font-bold text-navy-900">New totals</h2>
        {totals ? (
          <dl className="grid grid-cols-2 gap-y-1 text-sm tabular-nums" data-testid="edit-totals">
            <dt className="text-muted">Subtotal</dt>
            <dd className="text-right">{formatRs(totals.subtotal)}</dd>
            {totals.discount.greaterThan(0) && (
              <>
                <dt className="text-muted">Discount</dt>
                <dd className="text-right">− {formatRs(totals.discount)}</dd>
              </>
            )}
            {totals.tax.greaterThan(0) && (
              <>
                <dt className="text-muted">Tax</dt>
                <dd className="text-right">{formatRs(totals.tax)}</dd>
              </>
            )}
            <dt className="font-bold text-navy-900">Total</dt>
            <dd className="text-right font-bold text-navy-900" data-testid="edit-total">{formatRs(totals.grandTotal)}</dd>
            {del ? (
              <>
                <dt className="text-muted">Delivery fare</dt>
                <dd className="text-right">{formatRs(fare)}</dd>
                <dt className="font-semibold">Rider collects</dt>
                <dd className="text-right font-semibold" data-testid="edit-collect">{formatRs(collectAmount(del.payMode === "COD", totals.grandTotal, fare))}</dd>
              </>
            ) : (
              <>
                <dt className="text-muted">Paid</dt>
                <dd className="text-right">{formatRs(money(paid))}</dd>
                <dt className="text-muted">{paid.greaterThanOrEqualTo(totals.grandTotal) ? "Change" : "Short by"}</dt>
                <dd className={`text-right ${paid.lessThan(totals.grandTotal) ? "font-semibold text-brand-red" : ""}`}>{formatRs(money(paid.minus(totals.grandTotal).abs()))}</dd>
              </>
            )}
          </dl>
        ) : (
          <p className="text-sm text-brand-red">Check the quantities, prices and discount.</p>
        )}
      </section>

      <section className="rounded-2xl border border-line bg-white p-4">
        <label className={small}>
          Reason for the change (saved in the history)
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} placeholder="e.g. Customer took 3 pcs instead of 5" className={`${inputClass} mt-1`} />
        </label>
        {error && (
          <p role="alert" className="mt-3 rounded-lg border border-brand-red/30 bg-brand-red/5 px-3 py-2 text-sm text-brand-red">
            {error}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={save} disabled={pending || !totals || reason.trim().length < 3} className={btn("primary")}>
            {pending ? "Saving…" : `Save changes to ${p.docNo}`}
          </button>
          <a href={p.backHref} className={btn("outline")}>
            Cancel
          </a>
        </div>
        <p className="mt-2 text-xs text-muted">Stock at the branch is adjusted by the difference only. The previous version stays in the edit history.</p>
      </section>
    </div>
  );
}
