import "server-only";
import { db } from "@/lib/db/client";
import type { Prisma } from "@/generated/prisma/client";
import { startOfPktDay } from "@/lib/dates";
import { d } from "@/lib/calculations/money";

/** Dashboard figures straight from recorded sales (voided sales excluded, refunds subtracted). */
export async function getOverview(branchIds: string[] | null) {
  const branchWhere: Prisma.SaleWhereInput = branchIds ? { branchId: { in: branchIds } } : {};
  const today: Prisma.SaleWhereInput = { ...branchWhere, createdAt: { gte: startOfPktDay() }, status: { not: "VOIDED" } };

  const [todayAgg, allAgg, payments, byBranch, recent, top] = await Promise.all([
    db.sale.aggregate({ where: today, _sum: { grandTotal: true, refundedTotal: true }, _count: true }),
    db.sale.aggregate({ where: { ...branchWhere, status: { not: "VOIDED" } }, _sum: { grandTotal: true, refundedTotal: true }, _count: true }),
    db.payment.groupBy({ by: ["method"], where: { sale: today }, _sum: { amount: true } }),
    db.sale.groupBy({ by: ["branchId"], where: today, _sum: { grandTotal: true }, _count: true }),
    db.sale.findMany({ where: branchWhere, orderBy: { createdAt: "desc" }, take: 8, include: { branch: { select: { code: true } }, cashier: { select: { name: true } } } }),
    db.saleItem.groupBy({ by: ["name"], where: { sale: today }, _sum: { lineTotal: true, quantity: true }, orderBy: { _sum: { lineTotal: "desc" } }, take: 5 }),
  ]);
  const branchNames = new Map((await db.branch.findMany({ where: { id: { in: byBranch.map((b) => b.branchId) } }, select: { id: true, name: true } })).map((b) => [b.id, b.name]));

  // Change given back is not "collected": cash collected = cash payments − change on those sales.
  const cashToday = await db.sale.aggregate({ where: { ...today, payments: { some: { method: "CASH" } } }, _sum: { changeDue: true } });
  const cashPaid = payments.find((p) => p.method === "CASH")?._sum.amount ?? 0;

  const deliveryWhere: Prisma.DeliveryOrderWhereInput = { ...(branchIds && { branchId: { in: branchIds } }), createdAt: { gte: startOfPktDay() }, status: { not: "CANCELLED" } };
  const [deliveriesToday, deliveriesOpen] = await Promise.all([
    db.deliveryOrder.aggregate({ where: deliveryWhere, _sum: { grandTotal: true }, _count: true }),
    db.deliveryOrder.count({ where: { ...(branchIds && { branchId: { in: branchIds } }), status: { in: ["PENDING", "DISPATCHED"] } } }),
  ]);

  return {
    deliveriesToday: { count: deliveriesToday._count, total: d(deliveriesToday._sum.grandTotal) },
    deliveriesOpen,
    todaySales: d(todayAgg._sum.grandTotal).minus(d(todayAgg._sum.refundedTotal)),
    todayCount: todayAgg._count,
    totalSales: d(allAgg._sum.grandTotal).minus(d(allAgg._sum.refundedTotal)),
    totalCount: allAgg._count,
    cashCollected: d(cashPaid).minus(d(cashToday._sum.changeDue)),
    payments: payments.map((p) => ({ method: p.method, amount: d(p._sum.amount) })),
    branches: byBranch.map((b) => ({ name: branchNames.get(b.branchId) ?? "—", total: d(b._sum.grandTotal), count: b._count })),
    top: top.map((t) => ({ name: t.name, total: d(t._sum.lineTotal), qty: d(t._sum.quantity) })),
    recent,
  };
}
