import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { branchFilter } from "@/lib/permissions";
import { getOverview } from "@/features/reports/overview";
import { formatQty, formatRs } from "@/lib/calculations/money";
import { dateTime } from "@/lib/dates";
import { Card, PageHeader } from "@/components/ui";
import Link from "next/link";
import { NavIcon } from "@/components/layout/admin-nav";
import { db } from "@/lib/db/client";
import { can } from "@/lib/permissions";
import { stockReport } from "@/features/inventory/report";
import { stockQty } from "@/features/inventory/units";
import { METHOD_LABEL as METHOD } from "@/lib/payment-methods";
import { d } from "@/lib/calculations/money";
import { listAccounts } from "@/features/accounts/service";
import { accountNo } from "@/features/accounts/format";

export const metadata: Metadata = { title: "Overview" };


export default async function OverviewPage() {
  const user = await requirePermission("admin.view");
  const scope = branchFilter(user);
  const showStock = can(user, "stock.view");
  const showAccounts = can(user, "accounts.view");
  const [o, stock, branchCodes, accounts] = await Promise.all([
    getOverview(scope),
    showStock ? stockReport({ branchIds: scope }) : Promise.resolve([]),
    db.branch.findMany({ select: { id: true, code: true } }),
    showAccounts ? listAccounts({ status: "all" }) : Promise.resolve([]),
  ]);
  const owing = accounts.filter((a) => d(a.balance).greaterThan(0)).sort((a, b) => d(b.balance).comparedTo(a.balance));
  const owed = owing.reduce((s, a) => s.plus(a.balance), d(0));
  const code = new Map(branchCodes.map((b) => [b.id, b.code]));
  const need = stock.filter((r) => r.status !== "OK").sort((a, b) => a.current.comparedTo(b.current));
  const stat = (label: string, value: string, note?: string) => (
    <div className="min-w-0 rounded-2xl border border-line bg-white p-3.5 shadow-[var(--shadow-card)] sm:p-5">
      <p className="text-xs text-muted sm:text-sm">{label}</p>
      <p className="mt-1 text-lg font-extrabold break-words text-navy-900 tabular-nums sm:text-2xl">{value}</p>
      {note && <p className="mt-1 text-[11px] leading-snug text-muted sm:text-xs">{note}</p>}
    </div>
  );
  const actions = [
    { href: "/pos", label: "New sale", icon: "pos", ok: can(user, "pos.sell"), primary: true },
    { href: "/admin/deliveries", label: "Deliveries", icon: "truck", ok: can(user, "delivery.view") },
    { href: "/admin/sales", label: "Bills", icon: "receipt", ok: can(user, "sales.view") },
    { href: "/admin/reports", label: "Reports", icon: "chart", ok: can(user, "reports.view") },
    { href: "/admin/accounts", label: "Accounts", icon: "hotel", ok: can(user, "accounts.view") },
    { href: "/admin/stock", label: "Stock", icon: "boxes", ok: can(user, "stock.view") },
  ].filter((a) => a.ok).slice(0, 4);
  return (
    <div className="max-w-6xl">
      <PageHeader title={user.role === "BRANCH_MANAGER" && user.branch ? `${user.branch.name} — Manager dashboard` : "Overview"} description={scope ? "Your branches only." : "All branches."} />
      {actions.length > 0 && (
        <nav aria-label="Quick actions" className="mb-4 grid grid-cols-4 gap-2 sm:mb-6 sm:gap-3">
          {actions.map((a) => (
            <Link
              key={a.href}
              href={a.href}
              className={`flex min-h-18 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2 text-center text-xs font-bold shadow-[var(--shadow-card)] sm:flex-row sm:gap-2 sm:text-sm ${a.primary ? "bg-brand-red text-white" : "border border-line bg-white text-navy-900"}`}
            >
              <NavIcon name={a.icon} size={22} />
              {a.label}
            </Link>
          ))}
        </nav>
      )}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {stat("Today's sales", formatRs(o.todaySales), `${o.todayCount} bill(s), after refunds`)}
        {stat("Cash collected today", formatRs(o.cashCollected), "Cash received minus change given")}
        {stat("All-time sales", formatRs(o.totalSales), `${o.totalCount} bill(s)`)}
        {stat("Delivery orders today", formatRs(o.deliveriesToday.total), `${o.deliveriesToday.count} order(s) · ${o.deliveriesOpen} open`)}
      </div>
      {showAccounts && accounts.length > 0 && (
        <section aria-labelledby="acc-h" className="mt-6 rounded-2xl border border-line bg-white p-4 shadow-[var(--shadow-card)] sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="acc-h" className="font-bold text-navy-900">
              Hotel & restaurant balances <span className="ms-1 text-brand-red tabular-nums" data-testid="overview-outstanding">{formatRs(owed.toFixed(2))}</span>
              <span className="ms-1 text-sm font-normal text-muted">outstanding · {owing.length} of {accounts.length} accounts</span>
            </h2>
            <Link href="/admin/accounts" className="text-sm font-semibold text-navy-900 underline">All accounts →</Link>
          </div>
          {owing.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No account owes anything.</p>
          ) : (
            <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {owing.slice(0, 6).map((a) => (
                <li key={a.id}>
                  <Link href={`/admin/accounts/${a.id}`} className="flex justify-between gap-2 rounded-lg bg-offwhite px-3 py-2 hover:bg-navy-100">
                    <span className="min-w-0 truncate"><span className="font-mono text-xs text-muted">{accountNo(a.number)}</span> {a.name}</span>
                    <span className="shrink-0 font-bold text-brand-red tabular-nums">{formatRs(a.balance)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {showStock && stock.length > 0 && (
        <section aria-labelledby="low-h" className="mt-6 rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[var(--shadow-card)]">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="low-h" className="font-bold text-navy-900">Stock running low {need.length > 0 && <span className="ms-1 rounded-full bg-amber-100 px-2 text-sm text-amber-900">{need.length}</span>}</h2>
            <Link href="/admin/stock" className="text-sm font-semibold text-navy-900 underline">Branch stock →</Link>
          </div>
          {need.length === 0 ? (
            <p className="mt-2 text-sm text-muted">All stocked items are above their low level.</p>
          ) : (
            <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {need.slice(0, 12).map((r) => (
                <li key={`${r.branchId}${r.key}`} className="flex justify-between gap-2 rounded-lg bg-offwhite px-3 py-2">
                  <span className="min-w-0 truncate"><span className="font-mono text-xs text-muted">{code.get(r.branchId)}</span> {r.name}</span>
                  <span className={`shrink-0 font-bold tabular-nums ${r.current.lessThanOrEqualTo(0) ? "text-brand-red" : "text-amber-700"}`}>{stockQty(r.current.toString(), r.unit, r.unitLabel)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {o.totalCount === 0 && (
        <p className="mt-6 rounded-xl border border-dashed border-line bg-white p-6 text-center text-sm text-muted">
          No sales recorded yet. Figures here come only from real bills made at the till.
        </p>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Today by payment method">
          {o.payments.length === 0 ? <p className="text-sm text-muted">No payments today.</p> : (
            <ul className="space-y-2 text-sm">{o.payments.map((p) => <li key={p.method} className="flex justify-between"><span>{METHOD[p.method]}</span><span className="font-semibold tabular-nums">{formatRs(p.amount)}</span></li>)}</ul>
          )}
        </Card>
        <Card title="Today by branch">
          {o.branches.length === 0 ? <p className="text-sm text-muted">No sales today.</p> : (
            <ul className="space-y-2 text-sm">{o.branches.map((b) => <li key={b.name} className="flex justify-between"><span>{b.name} ({b.count})</span><span className="font-semibold tabular-nums">{formatRs(b.total)}</span></li>)}</ul>
          )}
        </Card>
        <Card title="Top products today">
          {o.top.length === 0 ? <p className="text-sm text-muted">No sales today.</p> : (
            <ul className="space-y-2 text-sm">{o.top.map((t) => <li key={t.name} className="flex justify-between gap-2"><span className="truncate">{t.name} · {formatQty(t.qty)}</span><span className="font-semibold tabular-nums">{formatRs(t.total)}</span></li>)}</ul>
          )}
        </Card>
      </div>
      <Card title="Recent bills" className="mt-6">
        {o.recent.length === 0 ? <p className="text-sm text-muted">No bills yet.</p> : (
          <ul className="divide-y divide-line text-sm">
            {o.recent.map((s) => (
              <li key={s.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span className="font-mono">{s.receiptNo}</span>
                <span className="text-muted">{s.cashier.name} · {dateTime.format(s.createdAt)}</span>
                <span className={`font-semibold tabular-nums ${s.status === "VOIDED" ? "text-muted line-through" : ""}`}>{formatRs(s.grandTotal)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
