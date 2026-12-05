import { FilterPanel } from "@/components/ui/filter-panel";
import type { Metadata } from "next";
import type { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { saleScope } from "@/features/sales/queries";
import { SalesTable } from "@/features/sales/components/sales-table";
import { PageHeader } from "@/components/ui";
import { formatRs, d } from "@/lib/calculations/money";
import { startOfPktDay } from "@/lib/dates";
import { pageParam, param, qs } from "@/lib/search-params";
import Link from "next/link";
import { METHOD_LABEL, PAYMENT_METHODS } from "@/lib/payment-methods";

export const metadata: Metadata = { title: "Sales" };
const PAGE = 50;
const dayStart = (s: string | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00+05:00`) : undefined);

export default async function AdminSalesPage({ searchParams }: PageProps<"/admin/sales">) {
  const user = await requirePermission("sales.view");
  const sp = await searchParams;
  const f = { from: param(sp, "from", 10), to: param(sp, "to", 10), branch: param(sp, "branch", 40), status: param(sp, "status", 20), q: param(sp, "q", 30), pay: param(sp, "pay", 20), page: pageParam(sp) };
  const from = dayStart(f.from) ?? (f.q ? undefined : startOfPktDay());
  const toStart = dayStart(f.to);
  const to = toStart ? new Date(toStart.getTime() + 86400000) : undefined;
  const where: Prisma.SaleWhereInput = {
    ...saleScope(user),
    ...((from || to) && { createdAt: { ...(from && { gte: from }), ...(to && { lt: to }) } }),
    ...(f.branch && { branchId: f.branch }),
    ...(f.status && ["COMPLETED", "VOIDED", "REFUNDED", "PARTIALLY_REFUNDED"].includes(f.status) && { status: f.status as "COMPLETED" }),
    ...(f.q && { receiptNo: { contains: f.q.toUpperCase() } }),
    ...(f.pay && (PAYMENT_METHODS as readonly string[]).includes(f.pay) && { payments: { some: { method: f.pay as "CASH" } } }),
  };
  const [rows, total, agg, branches] = await Promise.all([
    db.sale.findMany({ where, orderBy: { createdAt: "desc" }, skip: (f.page - 1) * PAGE, take: PAGE, include: { branch: { select: { code: true } }, cashier: { select: { name: true } }, _count: { select: { items: true } } } }),
    db.sale.count({ where }),
    db.sale.aggregate({ where: { ...where, status: { not: "VOIDED" } }, _sum: { grandTotal: true, refundedTotal: true } }),
    db.branch.findMany({ where: { id: { in: user.branchIds } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <div className="max-w-6xl">
      <PageHeader title="Sales" description={`${total} bill(s) · net ${formatRs(d(agg._sum.grandTotal).minus(d(agg._sum.refundedTotal)))} (voided bills excluded)`} />
      <FilterPanel active={[f.to, f.branch, f.status, f.pay, f.q].filter(Boolean).length}>
      <form className="mb-4 grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-3 lg:grid-cols-[repeat(6,1fr)_auto]" role="search">
        <label className="text-xs font-semibold text-muted">From<input type="date" name="from" defaultValue={f.from ?? new Date(startOfPktDay().getTime() + 5 * 3600000).toISOString().slice(0, 10)} className="mt-1 h-10 w-full rounded-lg border border-line px-2 text-sm text-ink" /></label>
        <label className="text-xs font-semibold text-muted">To<input type="date" name="to" defaultValue={f.to} className="mt-1 h-10 w-full rounded-lg border border-line px-2 text-sm text-ink" /></label>
        <label className="text-xs font-semibold text-muted">Branch
          <select name="branch" defaultValue={f.branch ?? ""} className="mt-1 h-10 w-full rounded-lg border border-line px-2 text-sm text-ink">
            <option value="">All</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-muted">Status
          <select name="status" defaultValue={f.status ?? ""} className="mt-1 h-10 w-full rounded-lg border border-line px-2 text-sm text-ink">
            <option value="">All</option>
            <option value="COMPLETED">Completed</option>
            <option value="VOIDED">Voided</option>
            <option value="PARTIALLY_REFUNDED">Partly refunded</option>
            <option value="REFUNDED">Refunded</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-muted">Payment
          <select name="pay" defaultValue={f.pay ?? ""} className="mt-1 h-10 w-full rounded-lg border border-line px-2 text-sm text-ink">
            <option value="">All</option>
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-muted">Receipt no.<input name="q" defaultValue={f.q} className="mt-1 h-10 w-full rounded-lg border border-line px-2 font-mono text-sm text-ink" /></label>
        <button className="h-10 self-end rounded-lg bg-navy-900 px-4 text-sm font-semibold text-white">Show</button>
      </form>
      </FilterPanel>
      <SalesTable rows={rows} showBranch={branches.length > 1} />
      {total > PAGE && (
        <nav className="mt-4 flex justify-between text-sm" aria-label="Pagination">
          {f.page > 1 ? <Link href={`/admin/sales${qs({ ...f, page: f.page - 1 })}`} className="font-semibold">← Newer</Link> : <span />}
          {f.page * PAGE < total ? <Link href={`/admin/sales${qs({ ...f, page: f.page + 1 })}`} className="font-semibold">Older →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
