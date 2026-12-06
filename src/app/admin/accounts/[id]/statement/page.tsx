import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { param, qs } from "@/lib/search-params";
import { d, formatRs } from "@/lib/calculations/money";
import { methodLabel } from "@/lib/payment-methods";
import { dateTime } from "@/lib/dates";
import { getSettings } from "@/features/settings/queries";
import { getAccountLedger } from "@/features/accounts/service";
import { buildStatement, orderPayStates } from "@/features/accounts/ledger-calc";
import { accountNo, niceDay, orderNo, PAY_STATE_LABEL, paymentNo, presetRange, PRESET_LABEL, type RangePreset } from "@/features/accounts/format";
import { PrintThis } from "@/features/accounts/components/print-this";

export const metadata: Metadata = { title: "Account statement" };
export const dynamic = "force-dynamic";

const VIEWS = { ledger: "Ledger statement", payments: "Payment history", outstanding: "Outstanding balance" } as const;
type View = keyof typeof VIEWS;
const PRESETS: RangePreset[] = ["month", "lastMonth", "week", "today", "all", "custom"];

export default async function StatementPage({ params, searchParams }: PageProps<"/admin/accounts/[id]/statement">) {
  await requirePermission("accounts.view");
  const { id } = await params;
  const sp = await searchParams;
  const [data, settings] = await Promise.all([getAccountLedger(id), getSettings()]);
  if (!data) notFound();
  const { account: a, ledgerOrders, ledgerPayments, orders } = data;
  const view: View = (Object.keys(VIEWS) as View[]).find((v) => v === param(sp, "view")) ?? "ledger";
  const fromP = param(sp, "from");
  const toP = param(sp, "to");
  const range = presetRange(param(sp, "range") ?? (fromP || toP ? "custom" : "month"), fromP, toP);
  const { from, to } = range;
  const s = buildStatement(a.openingBalance.toString(), ledgerOrders, ledgerPayments, from, to);
  const pay = orderPayStates(a.openingBalance.toString(), ledgerOrders, ledgerPayments);
  const periodText = from && to ? (from === to ? niceDay(from) : `${niceDay(from)} – ${niceDay(to)}`) : "All dates";
  const sel = "mt-1 h-10 w-full rounded-lg border border-line bg-white px-2 text-sm text-ink";

  const payRows = ledgerPayments.filter((p) => (!from || p.day >= from) && (!to || p.day <= to));
  const dueRows = orders
    .filter((o) => o.status === "FULFILLED")
    .map((o) => ({ o, ps: pay.get(o.id)! }))
    .filter((x) => x.ps && x.ps.due.greaterThan(0));
  const current = buildStatement(a.openingBalance.toString(), ledgerOrders, ledgerPayments, null, null).closing;

  return (
    <div className="mx-auto max-w-4xl">
      <style>{`@media print { @page { size: A4; margin: 12mm; } body { background: #fff; } }`}</style>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={`/admin/accounts/${a.id}`} className="text-sm font-semibold text-muted hover:text-navy-900">
          ← {a.name}
        </Link>
        <div className="flex gap-2">
          <PrintThis label="Print" primary />
          <PrintThis label="Save as PDF" />
        </div>
      </div>
      <form className="mb-5 grid grid-cols-2 gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-[repeat(4,minmax(0,1fr))_auto] print:hidden" aria-label="Statement options">
        <label className="text-xs font-semibold text-muted">
          Statement
          <select name="view" defaultValue={view} className={sel}>
            {(Object.keys(VIEWS) as View[]).map((v) => (
              <option key={v} value={v}>
                {VIEWS[v]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-muted">
          Period
          <select name="range" defaultValue={range.preset} className={sel}>
            {PRESETS.map((p) => (
              <option key={p} value={p}>
                {PRESET_LABEL[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-muted">
          From (custom)
          <input type="date" name="from" defaultValue={from ?? ""} className={sel} />
        </label>
        <label className="text-xs font-semibold text-muted">
          To (custom)
          <input type="date" name="to" defaultValue={to ?? ""} className={sel} />
        </label>
        <button className="col-span-2 mt-auto h-10 rounded-lg bg-navy-900 px-5 text-sm font-semibold text-white sm:col-span-1">Show</button>
      </form>

      <article className="rounded-2xl border border-line bg-white p-5 shadow-[var(--shadow-card)] sm:p-8 print:rounded-none print:border-0 print:p-0 print:shadow-none" data-testid="statement">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-navy-900 pb-4">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-small.webp" alt="" width={155} height={112} className="h-12 w-auto" />
            <div>
              <p className="text-xl font-extrabold text-navy-900">{settings.storeName}</p>
              <p className="text-sm text-muted">{VIEWS[view]}</p>
            </div>
          </div>
          <div className="text-sm sm:text-end">
            <p>
              <span className="text-muted">Period: </span>
              <span className="font-semibold" data-testid="statement-period">
                {periodText}
              </span>
            </p>
            <p className="text-xs text-muted">Printed {dateTime.format(new Date())}</p>
          </div>
        </header>

        <section className="grid gap-x-6 gap-y-1 border-b border-line py-4 text-sm sm:grid-cols-2">
          <p>
            <span className="text-muted">Customer: </span>
            <span className="font-bold">{a.name}</span>
          </p>
          <p>
            <span className="text-muted">Account ID: </span>
            <span className="font-mono font-bold">{accountNo(a.number)}</span>
          </p>
          {a.contactName && (
            <p>
              <span className="text-muted">Contact: </span>
              {a.contactName}
            </p>
          )}
          {a.phone && (
            <p>
              <span className="text-muted">Phone: </span>
              {a.phone}
            </p>
          )}
          {a.address && (
            <p className="sm:col-span-2">
              <span className="text-muted">Address: </span>
              {a.address}
            </p>
          )}
        </section>

        {view !== "outstanding" && (
          <section className="grid grid-cols-2 gap-2 py-4 sm:grid-cols-4" aria-label="Summary">
            <Sum label={from ? "Previous balance" : "Opening balance"} value={s.previous.toFixed(2)} />
            <Sum label="Orders" value={s.purchases.toFixed(2)} />
            <Sum label="Payments" value={s.paid.toFixed(2)} />
            <Sum label={to ? "Balance at end" : "Current balance"} value={s.closing.toFixed(2)} strong testId="statement-closing" />
          </section>
        )}

        {view === "ledger" && (
          <div className="overflow-x-auto print:overflow-visible"><table className="w-full min-w-[560px] text-sm print:min-w-0">
            <thead className="border-y border-line bg-offwhite text-left text-xs text-muted uppercase print:bg-transparent">
              <tr>
                <th className="px-2 py-2">Date</th>
                <th className="px-2 py-2">Ref</th>
                <th className="px-2 py-2">Details</th>
                <th className="px-2 py-2 text-end">Debit</th>
                <th className="px-2 py-2 text-end">Credit</th>
                <th className="px-2 py-2 text-end">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <tr>
                <td className="px-2 py-1.5">{from ? niceDay(from) : niceDay(a.openedOn)}</td>
                <td className="px-2 py-1.5" />
                <td className="px-2 py-1.5 font-semibold">{from ? "Balance brought forward" : "Opening balance"}</td>
                <td className="px-2 py-1.5" />
                <td className="px-2 py-1.5" />
                <td className="px-2 py-1.5 text-end font-semibold tabular-nums">{formatRs(s.previous.toFixed(2))}</td>
              </tr>
              {s.entries.map((e) => (
                <tr key={`${e.kind}${e.id}`} className="break-inside-avoid">
                  <td className="px-2 py-1.5 whitespace-nowrap">{niceDay(e.day)}</td>
                  <td className="px-2 py-1.5 font-mono text-xs whitespace-nowrap">{e.kind === "order" ? orderNo(e.number) : paymentNo(e.number)}</td>
                  <td className="px-2 py-1.5">{e.kind === "order" ? e.summary : `Payment · ${methodLabel(e.method)}${e.reference ? ` · ${e.reference}` : ""}`}</td>
                  <td className="px-2 py-1.5 text-end tabular-nums">{e.debit.isZero() ? "" : formatRs(e.debit.toFixed(2))}</td>
                  <td className="px-2 py-1.5 text-end tabular-nums">{e.credit.isZero() ? "" : formatRs(e.credit.toFixed(2))}</td>
                  <td className="px-2 py-1.5 text-end font-semibold tabular-nums">{formatRs(e.balance.toFixed(2))}</td>
                </tr>
              ))}
              {s.entries.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-2 py-4 text-center text-muted">
                    No orders or payments in this period.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="border-t-2 border-navy-900 font-bold">
              <tr>
                <td className="px-2 py-2" colSpan={3}>
                  Totals / closing balance
                </td>
                <td className="px-2 py-2 text-end tabular-nums">{formatRs(s.purchases.toFixed(2))}</td>
                <td className="px-2 py-2 text-end tabular-nums">{formatRs(s.paid.toFixed(2))}</td>
                <td className="px-2 py-2 text-end tabular-nums">{formatRs(s.closing.toFixed(2))}</td>
              </tr>
            </tfoot>
          </table></div>
        )}

        {view === "payments" && (
          <div className="overflow-x-auto print:overflow-visible"><table className="w-full min-w-[560px] text-sm print:min-w-0">
            <thead className="border-y border-line bg-offwhite text-left text-xs text-muted uppercase print:bg-transparent">
              <tr>
                <th className="px-2 py-2">Date</th>
                <th className="px-2 py-2">Ref</th>
                <th className="px-2 py-2">Method</th>
                <th className="px-2 py-2">Reference</th>
                <th className="px-2 py-2">Received by</th>
                <th className="px-2 py-2 text-end">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {payRows.map((p) => (
                <tr key={p.id} className={p.voided ? "text-muted line-through" : ""}>
                  <td className="px-2 py-1.5">{niceDay(p.day)}</td>
                  <td className="px-2 py-1.5 font-mono text-xs">{paymentNo(p.number)}</td>
                  <td className="px-2 py-1.5">{methodLabel(p.method)}</td>
                  <td className="px-2 py-1.5">{p.reference ?? "—"}</td>
                  <td className="px-2 py-1.5">{p.receivedBy}</td>
                  <td className="px-2 py-1.5 text-end tabular-nums">{formatRs(d(p.amount).toFixed(2))}</td>
                </tr>
              ))}
              {payRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-2 py-4 text-center text-muted">
                    No payments in this period.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="border-t-2 border-navy-900 font-bold">
              <tr>
                <td className="px-2 py-2" colSpan={5}>
                  Total received{payRows.some((p) => p.voided) ? " (voided payments not counted)" : ""}
                </td>
                <td className="px-2 py-2 text-end tabular-nums">{formatRs(s.paid.toFixed(2))}</td>
              </tr>
            </tfoot>
          </table></div>
        )}

        {view === "outstanding" && (
          <>
            <section className="py-4">
              <p className="text-sm text-muted">Outstanding balance as of today</p>
              <p className={`text-3xl font-extrabold tabular-nums ${current.greaterThan(0) ? "text-brand-red" : "text-emerald-700"}`} data-testid="statement-outstanding">
                {current.lessThan(0) ? `${formatRs(current.abs().toFixed(2))} advance` : formatRs(current.toFixed(2))}
              </p>
              <p className="mt-1 text-xs text-muted">Payments are applied to the oldest dues first.</p>
            </section>
            <div className="overflow-x-auto print:overflow-visible"><table className="w-full min-w-[560px] text-sm print:min-w-0">
              <thead className="border-y border-line bg-offwhite text-left text-xs text-muted uppercase print:bg-transparent">
                <tr>
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2">Order</th>
                  <th className="px-2 py-2 text-end">Amount</th>
                  <th className="px-2 py-2 text-end">Paid</th>
                  <th className="px-2 py-2 text-end">Due</th>
                  <th className="px-2 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {d(a.openingBalance.toString()).greaterThan(0) && (
                  <tr>
                    <td className="px-2 py-1.5">{niceDay(a.openedOn)}</td>
                    <td className="px-2 py-1.5">Previous balance</td>
                    <td className="px-2 py-1.5 text-end tabular-nums">{formatRs(a.openingBalance.toFixed(2))}</td>
                    <td className="px-2 py-1.5" colSpan={3} />
                  </tr>
                )}
                {dueRows.map(({ o, ps }) => (
                  <tr key={o.id}>
                    <td className="px-2 py-1.5">{niceDay(o.orderDate)}</td>
                    <td className="px-2 py-1.5 font-mono text-xs">{orderNo(o.number)}</td>
                    <td className="px-2 py-1.5 text-end tabular-nums">{formatRs(o.total.toFixed(2))}</td>
                    <td className="px-2 py-1.5 text-end tabular-nums">{formatRs(ps.paid.toFixed(2))}</td>
                    <td className="px-2 py-1.5 text-end font-semibold tabular-nums">{formatRs(ps.due.toFixed(2))}</td>
                    <td className="px-2 py-1.5">{PAY_STATE_LABEL[ps.state]}</td>
                  </tr>
                ))}
                {dueRows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-2 py-4 text-center text-muted">
                      All delivered orders are paid.
                    </td>
                  </tr>
                )}
              </tbody>
            </table></div>
          </>
        )}

        <footer className="mt-10 grid grid-cols-2 gap-10 text-center text-xs text-muted">
          <p className="border-t border-ink pt-1">Prepared by</p>
          <p className="border-t border-ink pt-1">Customer signature</p>
        </footer>
      </article>
      <p className="mt-3 text-center text-xs text-muted print:hidden">
        Tip: in the print window choose “Save as PDF” as the printer to download a PDF.{" "}
        <Link href={`/admin/accounts/${a.id}${qs({ from: from ?? undefined, to: to ?? undefined })}`} className="font-semibold text-navy-900 hover:underline">
          Back to account
        </Link>
      </p>
    </div>
  );
}

function Sum({ label, value, strong, testId }: { label: string; value: string; strong?: boolean; testId?: string }) {
  return (
    <div className={`rounded-xl border p-3 ${strong ? "border-navy-900 bg-navy-100/40" : "border-line"}`}>
      <p className="text-xs text-muted">{label}</p>
      <p className={`tabular-nums ${strong ? "text-lg font-extrabold text-navy-900" : "font-bold"}`} data-testid={testId}>
        {formatRs(value)}
      </p>
    </div>
  );
}
