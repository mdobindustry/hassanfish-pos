import { FilterPanel } from "@/components/ui/filter-panel";
import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { deliveryScope } from "@/features/delivery/queries";
import { DeliveryTable } from "@/features/delivery/components/delivery-table";
import { DELIVERY_STATUS, PAY_STATUS, PAY_STATUS_LABEL, SERVICES, SERVICE_LABEL, STATUS_LABEL } from "@/features/delivery/schema";
import { PageHeader } from "@/components/ui";
import { d, formatRs } from "@/lib/calculations/money";
import { pageParam, param, qs } from "@/lib/search-params";

export const metadata: Metadata = { title: "Delivery orders" };
const PAGE = 50;
const dayStart = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00+05:00`) : undefined);

export default async function AdminDeliveriesPage({ searchParams }: PageProps<"/admin/deliveries">) {
  const user = await requirePermission("delivery.view");
  const sp = await searchParams;
  const f = { from: param(sp, "from", 10), to: param(sp, "to", 10), branch: param(sp, "branch", 40), service: param(sp, "service", 10), status: param(sp, "status", 12), pay: param(sp, "pay", 10), q: param(sp, "q", 40), page: pageParam(sp) };
  const from = dayStart(f.from);
  const toStart = dayStart(f.to);
  const where: Prisma.DeliveryOrderWhereInput = {
    ...deliveryScope(user),
    ...((from || toStart) && { createdAt: { ...(from && { gte: from }), ...(toStart && { lt: new Date(toStart.getTime() + 86400000) }) } }),
    ...(f.branch && { branchId: f.branch }),
    ...(f.service && (SERVICES as readonly string[]).includes(f.service) && { service: f.service as "BYKEA" }),
    ...(f.status && (DELIVERY_STATUS as readonly string[]).includes(f.status) && { status: f.status as "PENDING" }),
    ...(f.pay && (PAY_STATUS as readonly string[]).includes(f.pay) && { paymentStatus: f.pay as "PAID" }),
    ...(f.q && { OR: [{ orderNo: { contains: f.q.toUpperCase() } }, { customerName: { contains: f.q, mode: "insensitive" } }, { customerPhone: { contains: f.q } }, { receiverPhone: { contains: f.q } }, { riderVehicle: { contains: f.q.toUpperCase() } }, { riderPhone: { contains: f.q } }, { address: { contains: f.q, mode: "insensitive" } }] }),
  };
  const [rows, total, agg, toCollect, branches] = await Promise.all([
    db.deliveryOrder.findMany({ where, orderBy: { createdAt: "desc" }, skip: (f.page - 1) * PAGE, take: PAGE, include: { branch: { select: { code: true } } } }),
    db.deliveryOrder.count({ where }),
    db.deliveryOrder.aggregate({ where: { ...where, status: { not: "CANCELLED" } }, _sum: { grandTotal: true, deliveryFare: true, collectAmount: true } }),
    db.deliveryOrder.aggregate({ where: { ...where, status: { not: "CANCELLED" }, paymentStatus: { not: "PAID" } }, _sum: { grandTotal: true } }),
    db.branch.findMany({ where: user.role === "SUPER_ADMIN" ? {} : { id: { in: user.branchIds } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const sel = "mt-1 h-10 w-full rounded-lg border border-line px-2 text-sm text-ink";
  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Delivery orders"
        description={`${total} order(s) · orders ${formatRs(d(agg._sum.grandTotal))} · delivery fares ${formatRs(d(agg._sum.deliveryFare))} · riders collect ${formatRs(d(agg._sum.collectAmount))} · products not yet paid ${formatRs(d(toCollect._sum.grandTotal))} (cancelled excluded)`}
      />
      <FilterPanel active={[f.from, f.to, f.branch, f.service, f.status, f.pay, f.q].filter(Boolean).length}>
      <form className="mb-4 grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-4 lg:grid-cols-[repeat(7,1fr)_auto]" role="search">
        <label className="text-xs font-semibold text-muted">From<input type="date" name="from" defaultValue={f.from} className={sel} /></label>
        <label className="text-xs font-semibold text-muted">To<input type="date" name="to" defaultValue={f.to} className={sel} /></label>
        <label className="text-xs font-semibold text-muted">Branch
          <select name="branch" defaultValue={f.branch ?? ""} className={sel}>
            <option value="">All</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-muted">Service
          <select name="service" defaultValue={f.service ?? ""} className={sel}>
            <option value="">All</option>
            {SERVICES.map((s) => <option key={s} value={s}>{SERVICE_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-muted">Status
          <select name="status" defaultValue={f.status ?? ""} className={sel}>
            <option value="">All</option>
            {DELIVERY_STATUS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-muted">Payment
          <select name="pay" defaultValue={f.pay ?? ""} className={sel}>
            <option value="">All</option>
            {PAY_STATUS.map((s) => <option key={s} value={s}>{PAY_STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-muted">Search<input name="q" defaultValue={f.q} placeholder="Name, phone, order or bike no" className={sel} /></label>
        <button className="h-10 self-end rounded-lg bg-navy-900 px-4 text-sm font-semibold text-white">Show</button>
      </form>
      </FilterPanel>
      <DeliveryTable rows={rows} showBranch={branches.length > 1} />
      {total > PAGE && (
        <nav className="mt-4 flex justify-between text-sm" aria-label="Pagination">
          {f.page > 1 ? <Link href={`/admin/deliveries${qs({ ...f, page: f.page - 1 })}`} className="font-semibold">← Newer</Link> : <span />}
          {f.page * PAGE < total ? <Link href={`/admin/deliveries${qs({ ...f, page: f.page + 1 })}`} className="font-semibold">Older →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
