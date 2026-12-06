import "server-only";
import { db } from "@/lib/db/client";
import type { Prisma } from "@/generated/prisma/client";
import { pktRange } from "./cleanup";

/**
 * A JSON copy of the sales and delivery records (optionally one date range / branch) plus the master data
 * needed to read them. Password hashes, sessions and login data are never included.
 */
export async function buildBackup(opts: { from?: string; to?: string; branchId?: string | null }) {
  const createdAt = opts.from && opts.to ? pktRange(opts.from, opts.to) : undefined;
  const where = { ...(createdAt && { createdAt }), ...(opts.branchId && { branchId: opts.branchId }) };
  const [sales, deliveryOrders, stockMovements, stockTransfers, branchStock, branches, categories, products, users, settings] = await Promise.all([
    db.sale.findMany({ where: where as Prisma.SaleWhereInput, orderBy: { createdAt: "asc" }, include: { items: { orderBy: { sortOrder: "asc" } }, payments: true, refunds: true, edits: true } }),
    db.deliveryOrder.findMany({ where: where as Prisma.DeliveryOrderWhereInput, orderBy: { createdAt: "asc" }, include: { items: { orderBy: { sortOrder: "asc" } }, edits: true } }),
    db.stockMovement.findMany({ where: where as Prisma.StockMovementWhereInput, orderBy: { createdAt: "asc" } }),
    db.stockTransfer.findMany({ where: where as Prisma.StockTransferWhereInput, orderBy: { createdAt: "asc" } }),
    db.branchStock.findMany({ where: opts.branchId ? { branchId: opts.branchId } : {} }),
    db.branch.findMany(),
    db.category.findMany(),
    db.product.findMany({ include: { variants: true, barcodes: true, prices: true } }),
    db.user.findMany({ select: { id: true, username: true, name: true, role: true, isActive: true, grantedPermissions: true, revokedPermissions: true, createdAt: true, branches: { select: { branchId: true } } } }),
    db.setting.findMany(),
  ]);
  // Hotel / restaurant accounts: always the full ledgers (a balance is meaningless without its history).
  const [businessAccounts, accountOrders, accountPayments, orderTickets] = await Promise.all([
    db.businessAccount.findMany({ orderBy: { number: "asc" } }),
    db.accountOrder.findMany({ orderBy: { number: "asc" }, include: { items: { orderBy: { sortOrder: "asc" } } } }),
    db.accountPayment.findMany({ orderBy: { number: "asc" } }),
    db.orderTicket.findMany({ where: where as Prisma.OrderTicketWhereInput, orderBy: { number: "asc" } }),
  ]);
  return {
    format: "hassan-fish-pos-backup",
    version: 2,
    exportedAt: new Date().toISOString(),
    scope: createdAt ? { from: opts.from, to: opts.to, branchId: opts.branchId ?? null } : { all: true, branchId: opts.branchId ?? null },
    counts: { sales: sales.length, deliveryOrders: deliveryOrders.length, stockMovements: stockMovements.length, businessAccounts: businessAccounts.length, accountOrders: accountOrders.length, accountPayments: accountPayments.length, orderTickets: orderTickets.length },
    sales,
    deliveryOrders,
    stockMovements,
    stockTransfers,
    branchStock,
    businessAccounts,
    accountOrders,
    accountPayments,
    orderTickets,
    master: { branches, categories, products, users, settings },
  };
}
