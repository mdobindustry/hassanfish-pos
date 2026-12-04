import Link from "next/link";
import type { ReactNode } from "react";
import { Table, td, th } from "@/components/ui";
import { d, formatRs, type Decimal } from "@/lib/calculations/money";
import { methodLabel, NEW_PAYMENT_METHODS } from "@/lib/payment-methods";
import { stockQty } from "@/features/inventory/units";
import type { UnitKey } from "@/features/catalog/schema";
import { DeliveryTable } from "@/features/delivery/components/delivery-table";
import { derived, type Analytics, type Figures, type ProductRow } from "@/features/reports/analytics";

const rs = (v: Decimal) => formatRs(v.toFixed(2));
const h2 = "mb-3 text-lg font-bold text-navy-900";
const sectionCls = "mb-8 break-inside-avoid-page";

/** Quantities per unit, e.g. "12.5 kg · 40 pcs". */
export function qtyByUnit(rows: ProductRow[], pick: (r: ProductRow) => Decimal = (r) => r.netQty) {
  const m = new Map<string, { unit: string; label: string | null; q: Decimal }>();
  for (const r of rows) {
    const k = `${r.unit}|${r.unitLabel ?? ""}`;
    const c = m.get(k) ?? { unit: r.unit, label: r.unitLabel, q: d(0) };
    c.q = c.q.plus(pick(r));
    m.set(k, c);
  }
  const parts = [...m.values()].filter((x) => !x.q.isZero()).map((x) => stockQty(x.q.toString(), x.unit as UnitKey, x.label));
  return parts.length ? parts.join(" · ") : "0";
}

function Stat({ label, value, sub, tone = "text-navy-900" }: { label: string; value: string; sub?: ReactNode; tone?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4 print:rounded-none print:p-2">
      <p className="text-[11px] font-bold tracking-wider text-muted uppercase">{label}</p>
      <p className={`mt-1 text-xl font-extrabold tabular-nums ${tone}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </div>
  );
}

function KV({ rows }: { rows: [ReactNode, ReactNode, ReactNode?][] }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-white">
      <table className="w-full text-sm">
        <tbody className="divide-y divide-line">
          {rows.map(([k, a, b], i) => (
            <tr key={i}>
              <th scope="row" className="px-3 py-2 text-left font-medium text-ink sm:px-4">
                {k}
                {b ? <span className="block text-xs font-normal text-muted sm:hidden">{b}</span> : null}
              </th>
              <td className="hidden px-4 py-2 text-end text-muted tabular-nums sm:table-cell">{b}</td>
              <td className="px-3 py-2 text-end font-semibold whitespace-nowrap tabular-nums sm:px-4">{a}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const n = (x: number, word = "order", plural = `${word}s`) => `${x} ${x === 1 ? word : plural}`;

/** Sales analytics + financial summary for one set of figures (a branch, or all branches combined). */
export function SalesAndFinance({ f, products }: { f: Figures; products: ProductRow[] }) {
  const x = derived(f);
  const methodRows = [...new Set<string>([...NEW_PAYMENT_METHODS, ...f.methods.keys()])].filter((m) => NEW_PAYMENT_METHODS.includes(m as never) || !(f.methods.get(m) ?? d(0)).isZero());
  const codPending = f.cod.amount.minus(f.codReceived.amount);
  return (
    <>
      <section aria-labelledby="sum-h" className={sectionCls}>
        <h2 id="sum-h" className="sr-only">
          Summary
        </h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6 print:grid-cols-6 print:gap-1">
          <Stat label="Total orders" value={String(x.orders)} sub={`${f.bills} in-store · ${f.deliveries.orders} delivery`} />
          <Stat label="Products sold" value={qtyByUnit(products)} sub="net of returns" />
          <Stat label="Total sales" value={rs(x.revenue)} sub={f.refundAmount.isZero() ? "products only" : `after ${rs(f.refundAmount)} refunds`} />
          <Stat label="Paid / received" value={rs(x.received)} tone="text-emerald-700" />
          <Stat label="Unpaid" value={rs(x.outstanding)} tone={x.outstanding.isZero() ? "text-navy-900" : "text-amber-700"} sub="delivery orders not yet paid" />
          <Stat label="Delivery fares" value={rs(f.deliveries.fare)} sub="paid to riders, not sales" />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2 print:grid-cols-2 print:gap-3 [&>*]:min-w-0">
        <section aria-labelledby="sales-h" className={sectionCls}>
          <h2 id="sales-h" className={h2}>
            Sales analytics
          </h2>
          <KV
            rows={[
              ["Total number of orders", x.orders, ""],
              ["Total products sold", qtyByUnit(products), ""],
              ["Total sales amount", rs(x.revenue), f.refundAmount.isZero() ? "" : `${rs(x.grossSales)} − ${rs(f.refundAmount)} refunds`],
              ["Total paid amount", rs(x.received), ""],
              ["Total unpaid amount", rs(x.outstanding), ""],
              ["Cash payments", rs(f.methods.get("CASH") ?? d(0)), ""],
              ["Bank transfers", rs(f.methods.get("BANK_TRANSFER") ?? d(0)), ""],
              ["EasyPaisa payments", rs(f.methods.get("EASYPAISA") ?? d(0)), ""],
              ["JazzCash payments", rs(f.methods.get("JAZZCASH") ?? d(0)), ""],
              ["Cash on delivery orders", rs(f.cod.amount), n(f.cod.orders)],
              ["Cancelled orders", rs(f.voidedAmount.plus(f.cancelledDeliveries.amount)), `${n(f.voided, "bill")} · ${n(f.cancelledDeliveries.orders, "delivery", "deliveries")}`],
              ["Returned orders (refunds)", rs(f.refundAmount), n(f.returned, "bill")],
              ["Delivery orders", rs(f.deliveries.amount), n(f.deliveries.orders)],
              ["In-store sales", rs(f.billsAmount), n(f.bills, "bill")],
            ]}
          />
        </section>

        <section aria-labelledby="fin-h" className={sectionCls}>
          <h2 id="fin-h" className={h2}>
            Financial summary
          </h2>
          <KV
            rows={[
              ["Total revenue (sales after refunds)", rs(x.revenue), ""],
              ["Total amount received", rs(x.received), ""],
              ["Outstanding payments", rs(x.outstanding), codPending.isZero() ? "" : `COD not yet handed in: ${rs(codPending)}`],
              ["Total delivery charges (fares)", rs(f.deliveries.fare), "collected by riders"],
              ["Total COD collection amount", rs(f.cod.collect), `order ${rs(f.cod.amount)} + fares ${rs(f.cod.fare)}`],
            ]}
          />
          <h3 className="mt-4 mb-2 text-sm font-bold text-navy-900">Payment method-wise breakdown</h3>
          <div className="overflow-x-auto rounded-2xl border border-line bg-white">
            <table className="w-full text-sm">
              <thead className="bg-offwhite text-left text-xs font-semibold tracking-wide text-muted uppercase">
                <tr>
                  <th className="px-3 py-2">Method</th>
                  <th className="px-3 py-2 text-end">In-store</th>
                  <th className="px-3 py-2 text-end">Delivery</th>
                  <th className="px-3 py-2 text-end">Refunds</th>
                  <th className="px-3 py-2 text-end">Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular-nums">
                {methodRows.map((m) => (
                  <tr key={m}>
                    <td className="px-3 py-1.5 font-medium">{methodLabel(m)}</td>
                    <td className="px-3 py-1.5 text-end">{rs(f.storeMethods.get(m) ?? d(0))}</td>
                    <td className="px-3 py-1.5 text-end">{rs(f.deliveryMethods.get(m) ?? d(0))}</td>
                    <td className="px-3 py-1.5 text-end">{(f.refundMethods.get(m) ?? d(0)).isZero() ? "—" : `−${rs(f.refundMethods.get(m)!)}`}</td>
                    <td className="px-3 py-1.5 text-end font-semibold">{rs(f.methods.get(m) ?? d(0))}</td>
                  </tr>
                ))}
                {!codPending.isZero() && (
                  <tr className="text-amber-800">
                    <td className="px-3 py-1.5 font-medium">Cash on delivery (with riders)</td>
                    <td className="px-3 py-1.5 text-end">—</td>
                    <td className="px-3 py-1.5 text-end">{rs(codPending)}</td>
                    <td className="px-3 py-1.5 text-end">—</td>
                    <td className="px-3 py-1.5 text-end">not yet</td>
                  </tr>
                )}
              </tbody>
              <tfoot className="border-t-2 border-line font-bold tabular-nums">
                <tr>
                  <td className="px-3 py-2">Total</td>
                  <td className="px-3 py-2 text-end">{rs(f.billsAmount)}</td>
                  <td className="px-3 py-2 text-end">{rs(f.deliveryPaid)}</td>
                  <td className="px-3 py-2 text-end">{f.refundAmount.isZero() ? "—" : `−${rs(f.refundAmount)}`}</td>
                  <td className="px-3 py-2 text-end">{rs(x.received)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}

/** Product-wise and category-wise sales. */
export function ProductSales({ rows, title = "Product-wise sales", id = "prod-h", limit }: { rows: ProductRow[]; title?: string; id?: string; limit?: number }) {
  const total = rows.reduce((s, r) => s.plus(r.netAmount), d(0));
  const shown = limit ? rows.slice(0, limit) : rows;
  const cats = new Map<string, { items: number; amount: Decimal; rows: ProductRow[] }>();
  for (const r of rows) {
    const c = cats.get(r.category) ?? { items: 0, amount: d(0), rows: [] };
    c.items++;
    c.amount = c.amount.plus(r.netAmount);
    c.rows.push(r);
    cats.set(r.category, c);
  }
  return (
    <section aria-labelledby={id} className={sectionCls}>
      <h2 id={id} className={h2}>
        {title}
        {limit && rows.length > limit && <span className="ms-2 text-sm font-normal text-muted">top {limit} of {rows.length}</span>}
      </h2>
      <Table
        head={
          <tr>
            <th className={th}>#</th>
            <th className={th}>Product</th>
            <th className={th}>Category</th>
            <th className={`${th} text-end`}>Qty sold</th>
            <th className={`${th} text-end`}>Returned</th>
            <th className={`${th} text-end`}>Sales amount</th>
            <th className={`${th} w-40`}>Performance</th>
          </tr>
        }
        empty={rows.length === 0 ? <p className="p-6 text-center text-sm text-muted">No products sold in this period.</p> : undefined}
      >
        {shown.map((r, i) => {
          const share = total.isZero() ? 0 : r.netAmount.dividedBy(total).times(100).toNumber();
          return (
            <tr key={`${r.key}${r.unit}`}>
              <td className={`${td} text-muted tabular-nums`}>{i + 1}</td>
              <td className={`${td} font-semibold`}>
                {r.name}
                <span className="block text-xs font-normal text-muted">
                  {!r.storeQty.isZero() && `in-store ${stockQty(r.storeQty.toString(), r.unit as UnitKey, r.unitLabel)}`}
                  {!r.storeQty.isZero() && !r.deliveryQty.isZero() && " · "}
                  {!r.deliveryQty.isZero() && `delivery ${stockQty(r.deliveryQty.toString(), r.unit as UnitKey, r.unitLabel)}`}
                </span>
              </td>
              <td className={td}>{r.category}</td>
              <td className={`${td} text-end tabular-nums`}>{stockQty(r.netQty.toString(), r.unit as UnitKey, r.unitLabel)}</td>
              <td className={`${td} text-end text-muted tabular-nums`}>{r.returnedQty.isZero() ? "—" : stockQty(r.returnedQty.toString(), r.unit as UnitKey, r.unitLabel)}</td>
              <td className={`${td} text-end font-semibold tabular-nums`}>{rs(r.netAmount)}</td>
              <td className={td}>
                <div className="flex items-center gap-2">
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-navy-100 print:border print:border-black/30" aria-hidden>
                    <span className="block h-full rounded-full bg-navy-700 print:bg-black" style={{ width: `${Math.max(0, Math.min(100, share))}%` }} />
                  </span>
                  <span className="w-12 text-end text-xs tabular-nums">{share.toFixed(1)}%</span>
                </div>
              </td>
            </tr>
          );
        })}
      </Table>
      {!limit && cats.size > 0 && (
        <>
          <h3 className="mt-4 mb-2 text-sm font-bold text-navy-900">Category-wise</h3>
          <Table
            head={
              <tr>
                <th className={th}>Category</th>
                <th className={`${th} text-end`}>Products</th>
                <th className={`${th} text-end`}>Qty sold</th>
                <th className={`${th} text-end`}>Sales amount</th>
                <th className={`${th} text-end`}>Share</th>
              </tr>
            }
          >
            {[...cats.entries()]
              .sort((a, b) => b[1].amount.comparedTo(a[1].amount))
              .map(([name, c]) => (
                <tr key={name}>
                  <td className={`${td} font-semibold`}>{name}</td>
                  <td className={`${td} text-end`}>{c.items}</td>
                  <td className={`${td} text-end tabular-nums`}>{qtyByUnit(c.rows)}</td>
                  <td className={`${td} text-end font-semibold tabular-nums`}>{rs(c.amount)}</td>
                  <td className={`${td} text-end tabular-nums`}>{total.isZero() ? "—" : `${c.amount.dividedBy(total).times(100).toFixed(1)}%`}</td>
                </tr>
              ))}
            <tr className="bg-offwhite font-bold">
              <td className={td}>Total</td>
              <td className={`${td} text-end`}>{rows.length}</td>
              <td className={`${td} text-end tabular-nums`}>{qtyByUnit(rows)}</td>
              <td className={`${td} text-end tabular-nums`}>{rs(total)}</td>
              <td className={`${td} text-end`}>100%</td>
            </tr>
          </Table>
        </>
      )}
    </section>
  );
}

/** Branch comparison, payment split per branch and the day/week/month trend per branch. */
export function BranchAnalytics({ a, branches, unit }: { a: Analytics; branches: { id: string; name: string; code: string }[]; unit: "day" | "week" | "month" }) {
  const list = branches.map((b) => ({ b, f: a.byBranch.get(b.id)! })).filter((x) => x.f);
  const buckets = [...new Set(a.trend.map((t) => t.bucket))].sort();
  const cell = (bucket: string, id: string) => a.trend.find((t) => t.bucket === bucket && t.branchId === id);
  const fmtBucket = (s: string) => {
    const t = new Date(`${s}T00:00:00Z`);
    if (unit === "month") return new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }).format(t);
    const day = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }).format(t);
    return unit === "week" ? `Week of ${day}` : `${day} (${new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(t)})`;
  };
  const T = derived(a.total);
  return (
    <section aria-labelledby="br-h" className={sectionCls}>
      <h2 id="br-h" className={h2}>
        Branch-wise analytics
      </h2>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full text-sm">
          <thead className="bg-offwhite text-left text-xs font-semibold tracking-wide text-muted uppercase">
            <tr>
              <th className="px-3 py-2">Branch</th>
              <th className="px-3 py-2 text-end">Orders</th>
              <th className="px-3 py-2 text-end">In-store</th>
              <th className="px-3 py-2 text-end">Delivery</th>
              <th className="px-3 py-2 text-end">Refunds</th>
              <th className="px-3 py-2 text-end">Total sales</th>
              <th className="px-3 py-2 text-end">Received</th>
              <th className="px-3 py-2 text-end">Unpaid</th>
              <th className="px-3 py-2 text-end">Fares</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line tabular-nums">
            {list.map(({ b, f }) => {
              const x = derived(f);
              return (
                <tr key={b.id}>
                  <td className="px-3 py-2 font-semibold">{b.name}</td>
                  <td className="px-3 py-2 text-end">{x.orders}</td>
                  <td className="px-3 py-2 text-end">{rs(f.billsAmount)}</td>
                  <td className="px-3 py-2 text-end">{rs(f.deliveries.amount)}</td>
                  <td className="px-3 py-2 text-end">{f.refundAmount.isZero() ? "—" : `−${rs(f.refundAmount)}`}</td>
                  <td className="px-3 py-2 text-end font-bold">{rs(x.revenue)}</td>
                  <td className="px-3 py-2 text-end">{rs(x.received)}</td>
                  <td className="px-3 py-2 text-end">{rs(x.outstanding)}</td>
                  <td className="px-3 py-2 text-end">{rs(f.deliveries.fare)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t-2 border-line font-bold tabular-nums">
            <tr>
              <td className="px-3 py-2">All branches</td>
              <td className="px-3 py-2 text-end">{T.orders}</td>
              <td className="px-3 py-2 text-end">{rs(a.total.billsAmount)}</td>
              <td className="px-3 py-2 text-end">{rs(a.total.deliveries.amount)}</td>
              <td className="px-3 py-2 text-end">{a.total.refundAmount.isZero() ? "—" : `−${rs(a.total.refundAmount)}`}</td>
              <td className="px-3 py-2 text-end">{rs(T.revenue)}</td>
              <td className="px-3 py-2 text-end">{rs(T.received)}</td>
              <td className="px-3 py-2 text-end">{rs(T.outstanding)}</td>
              <td className="px-3 py-2 text-end">{rs(a.total.deliveries.fare)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <h3 className="mt-5 mb-2 text-sm font-bold text-navy-900">Branch-wise payment breakdown (received)</h3>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full text-sm">
          <thead className="bg-offwhite text-left text-xs font-semibold tracking-wide text-muted uppercase">
            <tr>
              <th className="px-3 py-2">Branch</th>
              {NEW_PAYMENT_METHODS.map((m) => (
                <th key={m} className="px-3 py-2 text-end">
                  {methodLabel(m)}
                </th>
              ))}
              <th className="px-3 py-2 text-end">COD pending</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line tabular-nums">
            {[...list, { b: { id: "all", name: "All branches", code: "" }, f: a.total }].map(({ b, f }) => (
              <tr key={b.id} className={b.id === "all" ? "bg-offwhite font-bold" : ""}>
                <td className="px-3 py-2 font-semibold">{b.name}</td>
                {NEW_PAYMENT_METHODS.map((m) => (
                  <td key={m} className="px-3 py-2 text-end">
                    {rs(f.methods.get(m) ?? d(0))}
                  </td>
                ))}
                <td className="px-3 py-2 text-end">{rs(f.cod.amount.minus(f.codReceived.amount))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="mt-5 mb-2 text-sm font-bold text-navy-900">Branch-wise {unit === "day" ? "daily" : unit === "week" ? "weekly" : "monthly"} sales</h3>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full text-sm">
          <thead className="bg-offwhite text-left text-xs font-semibold tracking-wide text-muted uppercase">
            <tr>
              <th className="px-3 py-2">{unit === "day" ? "Day" : unit === "week" ? "Week" : "Month"}</th>
              {list.map(({ b }) => (
                <th key={b.id} className="px-3 py-2 text-end">
                  {b.name}
                </th>
              ))}
              {list.length > 1 && <th className="px-3 py-2 text-end">All branches</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-line tabular-nums">
            {buckets.length === 0 && (
              <tr>
                <td colSpan={list.length + 2} className="px-3 py-6 text-center text-muted">
                  No sales in this period.
                </td>
              </tr>
            )}
            {buckets.map((bk) => {
              let sum = d(0);
              let orders = 0;
              return (
                <tr key={bk}>
                  <td className="px-3 py-1.5 font-medium whitespace-nowrap">{fmtBucket(bk)}</td>
                  {list.map(({ b }) => {
                    const c = cell(bk, b.id);
                    const amt = c ? c.billsAmount.plus(c.deliveriesAmount) : d(0);
                    sum = sum.plus(amt);
                    orders += c ? c.bills + c.deliveries : 0;
                    return (
                      <td key={b.id} className="px-3 py-1.5 text-end">
                        {c ? (
                          <>
                            {rs(amt)}
                            <span className="block text-[11px] text-muted">{c.bills + c.deliveries} orders</span>
                          </>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    );
                  })}
                  {list.length > 1 && (
                    <td className="px-3 py-1.5 text-end font-semibold">
                      {rs(sum)}
                      <span className="block text-[11px] font-normal text-muted">{orders} orders</span>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-muted">Bills and delivery orders by the day they were made (cancelled excluded, refunds not deducted).</p>
    </section>
  );
}

/** Delivery & courier figures plus the order history. */
export function DeliveryReport({ f, history, showBranch, historyHref }: { f: Figures; history: Parameters<typeof DeliveryTable>[0]["rows"]; showBranch: boolean; historyHref: string }) {
  return (
    <section aria-labelledby="del-h" className={sectionCls}>
      <h2 id="del-h" className={h2}>
        Delivery &amp; courier report
      </h2>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 print:grid-cols-4 print:gap-1">
        <Stat label="Delivery orders" value={String(f.deliveries.orders)} sub={f.cancelledDeliveries.orders ? `${f.cancelledDeliveries.orders} cancelled (not counted)` : undefined} />
        <Stat label="Total delivery fare" value={rs(f.deliveries.fare)} />
        <Stat label="Collected by riders" value={rs(f.riderCollected)} sub="delivered orders" tone="text-emerald-700" />
        <Stat label="Still with riders" value={rs(f.riderPending)} sub="orders not yet delivered" tone={f.riderPending.isZero() ? "text-navy-900" : "text-amber-700"} />
      </div>
      <div className="grid gap-6 xl:grid-cols-2 print:grid-cols-2 print:gap-3 [&>*]:min-w-0">
        <div>
          <h3 className="mb-2 text-sm font-bold text-navy-900">By service</h3>
          <Table
            head={
              <tr>
                <th className={th}>Service</th>
                <th className={`${th} text-end`}>Orders</th>
                <th className={`${th} text-end`}>Order amount</th>
                <th className={`${th} text-end`}>Fares</th>
                <th className={`${th} text-end`}>Riders collect</th>
              </tr>
            }
            empty={f.byService.size === 0 ? <p className="p-6 text-center text-sm text-muted">No delivery orders in this period.</p> : undefined}
          >
            {[...f.byService.entries()]
              .sort((a, b) => b[1].orders - a[1].orders)
              .map(([s, g]) => (
                <tr key={s}>
                  <td className={`${td} font-semibold`}>{s}</td>
                  <td className={`${td} text-end`}>{g.orders}</td>
                  <td className={`${td} text-end tabular-nums`}>{rs(g.amount)}</td>
                  <td className={`${td} text-end tabular-nums`}>{rs(g.fare)}</td>
                  <td className={`${td} text-end tabular-nums`}>{rs(g.collect)}</td>
                </tr>
              ))}
          </Table>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-bold text-navy-900">Cash on delivery vs paid in advance</h3>
          <Table
            head={
              <tr>
                <th className={th}>Payment</th>
                <th className={`${th} text-end`}>Orders</th>
                <th className={`${th} text-end`}>Order amount</th>
                <th className={`${th} text-end`}>Fares</th>
                <th className={`${th} text-end`}>Riders collect</th>
              </tr>
            }
          >
            <tr>
              <td className={`${td} font-semibold`}>
                Cash on delivery
                <span className="block text-xs font-normal text-muted">
                  {f.codReceived.orders} of {f.cod.orders} handed in
                </span>
              </td>
              <td className={`${td} text-end`}>{f.cod.orders}</td>
              <td className={`${td} text-end tabular-nums`}>{rs(f.cod.amount)}</td>
              <td className={`${td} text-end tabular-nums`}>{rs(f.cod.fare)}</td>
              <td className={`${td} text-end font-semibold tabular-nums`}>{rs(f.cod.collect)}</td>
            </tr>
            <tr>
              <td className={`${td} font-semibold`}>Advance paid (all)</td>
              <td className={`${td} text-end`}>{f.advance.orders}</td>
              <td className={`${td} text-end tabular-nums`}>{rs(f.advance.amount)}</td>
              <td className={`${td} text-end tabular-nums`}>{rs(f.advance.fare)}</td>
              <td className={`${td} text-end font-semibold tabular-nums`}>{rs(f.advance.collect)}</td>
            </tr>
            {[...f.byAdvanceMethod.entries()].map(([m, g]) => (
              <tr key={m}>
                <td className={`${td} ps-8 text-muted`}>{methodLabel(m)}</td>
                <td className={`${td} text-end text-muted`}>{g.orders}</td>
                <td className={`${td} text-end text-muted tabular-nums`}>{rs(g.amount)}</td>
                <td className={`${td} text-end text-muted tabular-nums`}>{rs(g.fare)}</td>
                <td className={`${td} text-end text-muted tabular-nums`}>{rs(g.collect)}</td>
              </tr>
            ))}
            <tr className="bg-offwhite font-bold">
              <td className={td}>Total</td>
              <td className={`${td} text-end`}>{f.deliveries.orders}</td>
              <td className={`${td} text-end tabular-nums`}>{rs(f.deliveries.amount)}</td>
              <td className={`${td} text-end tabular-nums`}>{rs(f.deliveries.fare)}</td>
              <td className={`${td} text-end tabular-nums`}>{rs(f.deliveries.collect)}</td>
            </tr>
          </Table>
        </div>
      </div>
      <h3 className="mt-5 mb-2 flex items-baseline justify-between text-sm font-bold text-navy-900">
        Delivery order history
        <Link href={historyHref} className="text-xs font-semibold underline print:hidden">
          Open in Delivery orders
        </Link>
      </h3>
      <DeliveryTable rows={history} showBranch={showBranch} />
    </section>
  );
}
