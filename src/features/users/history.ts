import "server-only";
import { db } from "@/lib/db/client";

/** Records that point at a user. Any of these means the user is part of the history and is never removed. */
export async function userHistory(id: string) {
  const [sales, voids, refunds, shifts, cash, deliveries, stock, transfers, edits, tickets, accountOrders, accountPayments, purchases, issues, rawMoves, logs, prints] = await Promise.all([
    db.sale.count({ where: { cashierId: id } }),
    db.sale.count({ where: { voidedById: id } }),
    db.refund.count({ where: { createdById: id } }),
    db.cashierShift.count({ where: { userId: id } }),
    db.cashMovement.count({ where: { createdById: id } }),
    db.deliveryOrder.count({ where: { createdById: id } }),
    db.stockMovement.count({ where: { createdById: id } }),
    db.stockTransfer.count({ where: { createdById: id } }),
    db.invoiceEdit.count({ where: { editedById: id } }),
    db.orderTicket.count({ where: { createdById: id } }),
    db.accountOrder.count({ where: { createdById: id } }),
    db.accountPayment.count({ where: { receivedById: id } }),
    db.bulkPurchase.count({ where: { createdById: id } }),
    db.rawIssue.count({ where: { createdById: id } }),
    db.rawMovement.count({ where: { createdById: id } }),
    db.auditLog.count({ where: { actorId: id } }),
    db.printJob.count({ where: { requestedById: id } }),
  ]);
  const money = sales + voids + refunds + shifts + cash + deliveries + accountOrders + accountPayments + purchases;
  const total = money + stock + transfers + edits + tickets + issues + rawMoves + logs + prints;
  return { sales, deliveries, accountOrders, accountPayments, purchases, tickets, logs, money, total };
}
