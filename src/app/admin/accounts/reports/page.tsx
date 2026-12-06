import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { param, qs } from "@/lib/search-params";
import { d, formatQty, formatRs } from "@/lib/calculations/money";
import { methodLabel } from "@/lib/payment-methods";
import { PageHeader, Table, td, th } from "@/components/ui";
import { FilterPanel } from "@/components/ui/filter-panel";
import { accountsReport, paymentHistory } from "@/features/accounts/service";
import { accountNo, dateToDay, dayToDate, niceDay, orderNo, paymentNo, presetRange, PRESET_LABEL, type RangePreset } from "@/features/accounts/format";
import { BalanceText, StatCard } from "@/features/accounts/components/bits";
import { PrintThis } from "@/features/accounts/components/print-this";
import { unitText } from "@/features/inventory/units";

export const metadata: Metadata = { title: "Account reports" };
export const dynamic = "force-dynamic";

const VIEWS = { summary: "All accounts (consolidated)", daily: "Date-wise", products: "Product-wise", payments: "Payment history" } as const;
type View = keyof typeof VIEWS;
const PRESETS: RangePreset[] = ["today", "yesterday", "week", "month", "lastMonth", "all", "custom"];

export default async function AccountReportsPage({ searchParams }: PageProps<"/admin/accounts/reports">) {
  await requirePermission("accounts.view");
  const sp = await searchParams;
  const view: View = (Object.keys(VIEWS) as View[]).find((v) => v === param(sp, "view")) ?? "summary";
  const range = presetRange(param(sp, "range"), param(sp, "from"), param(sp, "to"));
  const { from, to } = range;
  const accountId = param(sp, "account") || null;
  const accounts = await db.businessAccount.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, number: true } });
  const report = await accountsReport(from, to, accountId);
  const totals = report.rows.reduce(
    (s, r) => ({ previous: s.previous.plus(r.previous), purchases: s.purchases.plus(r.purchases), paid: s.paid.plus(r.paid), closing: s.closing.plus(r.closing), orders: s.orders + r.orders }),
    { previous: d(0), purchases: d(0), paid: d(0), closing: d(0), orders: 0 },
  );
  const outstanding = report.rows.reduce((s, r) => (d(r.balanceNow).greaterThan(0) ? s.plus(r.balanceNow) : s), d(0));
  const periodText = from && to ? (from === to ? niceDay(from) : `${niceDay(from)} – ${niceDay(to)}`) : "All dates";
  const sel = "mt-1 h-10 w-full rounded-lg border border-line bg-white px-2 text-sm text-ink";
  const link = (extra: Record<string, string | undefined>) => `/admin/accounts/reports${qs({ view, range: range.preset, from: range.preset === "custom" ? (from ?? undefined) : undefined, to: range.preset === "custom" ? (to ?? undefined) : undefined, account: accountId ?? undefined, ...extra })}`;

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Account reports"
        description={`Hotel & restaurant accounts · ${periodText}${accountId ? ` · ${accounts.find((a) => a.id === accountId)?.name ?? ""}` : ""}`}
        back={{ href: "/admin/accounts", label: "Accounts" }}
        actions={<PrintThis label="Print report" />}
      />
      <FilterPanel active={(accountId ? 1 : 0) + (range.preset !== "month" ? 1 : 0)}>
        <form role="search" aria-label="Report filters" className="mb-5 grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-3 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto] print:hidden">
          <input type="hidden" name="view" value={view} />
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
          <label className="text-xs font-semibold text-muted lg:col-span-2">
            Customer
            <select name="account" defaultValue={accountId ?? ""} className={sel}>
              <option value="">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({accountNo(a.number)})
                </option>
              ))}
            </select>
          </label>
          <button className="mt-auto h-10 rounded-lg bg-navy-900 px-5 text-sm font-semibold text-white">Show</button>
        </form>
      </FilterPanel>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Purchases in period" value={formatRs(totals.purchases.toFixed(2))} hint={`${totals.orders} delivered orders`} />
        <StatCard label="Payments in period" value={formatRs(totals.paid.toFixed(2))} tone="green" />
        <StatCard label={to ? `Net balance on ${niceDay(to)}` : "Net balance"} value={formatRs(totals.closing.toFixed(2))} />
        <StatCard label="Outstanding today" value={formatRs(outstanding.toFixed(2))} tone="red" testId="report-outstanding" />
      </div>

      <nav aria-label="Report type" className="mb-4 flex gap-1 overflow-x-auto rounded-xl border border-line bg-white p-1 print:hidden">
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <Link key={v} href={link({ view: v })} aria-current={view === v ? "page" : undefined} className="flex-1 rounded-lg px-4 py-2 text-center text-sm font-semibold whitespace-nowrap text-muted hover:text-navy-900 aria-[current]:bg-navy-900 aria-[current]:text-white">
            {VIEWS[v]}
          </Link>
        ))}
      </nav>
      <h2 className="mb-3 hidden text-lg font-bold print:block">
        {VIEWS[view]} · {periodText}
      </h2>

      {view === "summary" && (
        <Table
          head={
            <tr>
              <th className={th}>Account</th>
              <th className={`${th} text-end`}>{from ? "Opening (period)" : "Previous balance"}</th>
              <th className={`${th} text-end`}>Purchases</th>
              <th className={`${th} text-end`}>Payments</th>
              <th className={`${th} text-end`}>Closing</th>
              <th className={th}>Orders</th>
              <th className={`${th} text-end`}>Balance today</th>
            </tr>
          }
          empty={report.rows.length === 0 ? <p className="p-8 text-center text-sm text-muted">No accounts yet.</p> : undefined}
        >
          {report.rows.map((r) => (
            <tr key={r.id} className="hover:bg-offwhite" data-testid="report-row">
              <td className={td}>
                <Link href={`/admin/accounts/${r.id}/statement${qs({ range: range.preset, from: from ?? undefined, to: to ?? undefined })}`} className="font-semibold text-navy-900 hover:underline">
                  {r.name}
                </Link>
                <span className="block font-mono text-xs text-muted">{accountNo(r.number)}</span>
              </td>
              <td className={`${td} text-end tabular-nums`}>{formatRs(r.previous)}</td>
              <td className={`${td} text-end tabular-nums`}>{formatRs(r.purchases)}</td>
              <td className={`${td} text-end tabular-nums text-emerald-700`}>{formatRs(r.paid)}</td>
              <td className={`${td} text-end font-semibold tabular-nums`}>{formatRs(r.closing)}</td>
              <td className={td}>{r.orders}</td>
              <td className={`${td} text-end`}>
                <BalanceText value={r.balanceNow} />
              </td>
            </tr>
          ))}
          {report.rows.length > 1 && (
            <tr className="bg-offwhite font-bold">
              <td className={td}>Total ({report.rows.length} accounts)</td>
              <td className={`${td} text-end tabular-nums`}>{formatRs(totals.previous.toFixed(2))}</td>
              <td className={`${td} text-end tabular-nums`}>{formatRs(totals.purchases.toFixed(2))}</td>
              <td className={`${td} text-end tabular-nums`}>{formatRs(totals.paid.toFixed(2))}</td>
              <td className={`${td} text-end tabular-nums`}>{formatRs(totals.closing.toFixed(2))}</td>
              <td className={td}>{totals.orders}</td>
              <td className={`${td} text-end tabular-nums`}>{formatRs(outstanding.toFixed(2))} due</td>
            </tr>
          )}
        </Table>
      )}

      {view === "daily" && <DailyView from={from} to={to} accountId={accountId} />}

      {view === "products" && (
        <Table
          head={
            <tr>
              <th className={th}>Product</th>
              <th className={`${th} text-end`}>Quantity</th>
              <th className={`${th} text-end`}>Avg. rate</th>
              <th className={`${th} text-end`}>Amount</th>
              <th className={th}>Order lines</th>
            </tr>
          }
          empty={report.products.length === 0 ? <p className="p-8 text-center text-sm text-muted">No delivered orders in this period.</p> : undefined}
        >
          {report.products.map((p) => {
            const q = d(p._sum.quantity?.toString() ?? 0);
            const amt = d(p._sum.lineTotal?.toString() ?? 0);
            return (
              <tr key={`${p.productId}${p.productName}`} className="hover:bg-offwhite">
                <td className={`${td} font-semibold`}>{p.productName}</td>
                <td className={`${td} text-end tabular-nums`}>
                  {formatQty(q.toFixed(3))} {unitText(p.unit, p.unitLabel)}
                </td>
                <td className={`${td} text-end tabular-nums`}>{q.isZero() ? "—" : formatRs(amt.dividedBy(q).toFixed(2))}</td>
                <td className={`${td} text-end font-semibold tabular-nums`}>{formatRs(amt.toFixed(2))}</td>
                <td className={td}>{p._count}</td>
              </tr>
            );
          })}
        </Table>
      )}

      {view === "payments" && <PaymentsView from={from} to={to} accountId={accountId} />}
    </div>
  );
}

async function DailyView({ from, to, accountId }: { from: string | null; to: string | null; accountId: string | null }) {
  const range = from && to ? { gte: dayToDate(from), lte: dayToDate(to) } : undefined;
  const [orders, payments] = await Promise.all([
    db.accountOrder.groupBy({ by: ["orderDate"], where: { status: "FULFILLED", ...(range && { orderDate: range }), ...(accountId && { accountId }) }, _sum: { total: true }, _count: true }),
    db.accountPayment.groupBy({ by: ["paidOn"], where: { voidedAt: null, ...(range && { paidOn: range }), ...(accountId && { accountId }) }, _sum: { amount: true }, _count: true }),
  ]);
  const days = new Map<string, { orders: number; purchases: ReturnType<typeof d>; payments: number; paid: ReturnType<typeof d> }>();
  const get = (k: string) => days.get(k) ?? { orders: 0, purchases: d(0), payments: 0, paid: d(0) };
  for (const o of orders) {
    const k = dateToDay(o.orderDate);
    const r = get(k);
    days.set(k, { ...r, orders: o._count, purchases: d(o._sum.total?.toString() ?? 0) });
  }
  for (const p of payments) {
    const k = dateToDay(p.paidOn);
    const r = get(k);
    days.set(k, { ...r, payments: p._count, paid: d(p._sum.amount?.toString() ?? 0) });
  }
  const list = [...days.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  return (
    <Table
      head={
        <tr>
          <th className={th}>Date</th>
          <th className={th}>Orders</th>
          <th className={`${th} text-end`}>Purchases</th>
          <th className={th}>Payments</th>
          <th className={`${th} text-end`}>Received</th>
          <th className={`${th} text-end`}>Net change</th>
        </tr>
      }
      empty={list.length === 0 ? <p className="p-8 text-center text-sm text-muted">Nothing in this period.</p> : undefined}
    >
      {list.map(([day, r]) => (
        <tr key={day} className="hover:bg-offwhite">
          <td className={`${td} font-semibold`}>{niceDay(day)}</td>
          <td className={td}>{r.orders}</td>
          <td className={`${td} text-end tabular-nums`}>{formatRs(r.purchases.toFixed(2))}</td>
          <td className={td}>{r.payments}</td>
          <td className={`${td} text-end tabular-nums text-emerald-700`}>{formatRs(r.paid.toFixed(2))}</td>
          <td className={`${td} text-end font-semibold tabular-nums`}>{formatRs(r.purchases.minus(r.paid).toFixed(2))}</td>
        </tr>
      ))}
    </Table>
  );
}

async function PaymentsView({ from, to, accountId }: { from: string | null; to: string | null; accountId: string | null }) {
  const rows = await paymentHistory(from, to, accountId);
  const total = rows.filter((p) => !p.voidedAt).reduce((s, p) => s.plus(p.amount.toString()), d(0));
  return (
    <Table
      head={
        <tr>
          <th className={th}>Date</th>
          <th className={th}>Payment</th>
          <th className={th}>Account</th>
          <th className={th}>Method</th>
          <th className={th}>Reference</th>
          <th className={th}>Received by</th>
          <th className={`${th} text-end`}>Amount</th>
        </tr>
      }
      empty={rows.length === 0 ? <p className="p-8 text-center text-sm text-muted">No payments in this period.</p> : undefined}
    >
      {rows.map((p) => (
        <tr key={p.id} className={p.voidedAt ? "text-muted line-through" : "hover:bg-offwhite"}>
          <td className={td}>{niceDay(p.paidOn)}</td>
          <td className={`${td} font-mono`}>
            {paymentNo(p.number)}
            {p.order && <span className="block text-xs">for {orderNo(p.order.number)}</span>}
          </td>
          <td className={td}>
            <Link href={`/admin/accounts/${p.account.id}?tab=payments`} className="font-semibold text-navy-900 hover:underline">
              {p.account.name}
            </Link>
          </td>
          <td className={td}>{methodLabel(p.method)}</td>
          <td className={td}>{p.reference ?? "—"}</td>
          <td className={td}>{p.receivedBy.name}</td>
          <td className={`${td} text-end font-semibold tabular-nums`}>{formatRs(p.amount.toFixed(2))}</td>
        </tr>
      ))}
      {rows.length > 0 && (
        <tr className="bg-offwhite font-bold">
          <td className={td} colSpan={6}>
            Total received (voided not counted)
          </td>
          <td className={`${td} text-end tabular-nums`}>{formatRs(total.toFixed(2))}</td>
        </tr>
      )}
    </Table>
  );
}
