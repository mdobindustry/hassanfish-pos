import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { verifyPassword } from "@/lib/auth/password";
import { d } from "@/lib/calculations/money";

/**
 * Database clean-up (Super Admin only). Deletes sales/delivery records that the admin explicitly picks.
 *
 * Never deleted here: users, branches, products, categories, prices, settings, current branch stock, the audit log,
 * and hotel / restaurant accounts with their orders, payments and ledgers (those are kept as financial records).
 * Stock already sold stays sold: deleting an old invoice does not put the items back into stock.
 * Stock history rows that pointed at a deleted invoice are kept (the link is cleared) unless the admin
 * also chooses "clear stock history" in a full clean-up.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const cleanupSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("selected"), saleIds: z.array(z.string().min(1)).max(500).default([]), deliveryIds: z.array(z.string().min(1)).max(500).default([]) }),
  z.object({ mode: z.literal("range"), from: z.string().regex(DAY), to: z.string().regex(DAY), branchId: z.string().min(1).nullable().default(null), sales: z.boolean().default(true), deliveries: z.boolean().default(true) }),
  z.object({ mode: z.literal("all"), clearStockHistory: z.boolean().default(false) }),
]);
export type CleanupInput = z.input<typeof cleanupSchema>;
type Parsed = z.infer<typeof cleanupSchema>;

/** PKT calendar days → [from 00:00, day after `to` 00:00). */
export function pktRange(from: string, to: string) {
  const a = new Date(`${from}T00:00:00+05:00`);
  const b = new Date(new Date(`${to}T00:00:00+05:00`).getTime() + 86400000);
  return { gte: a, lt: b };
}

function whereFor(c: Parsed): { sale: Prisma.SaleWhereInput | null; delivery: Prisma.DeliveryOrderWhereInput | null } {
  if (c.mode === "selected") return { sale: c.saleIds.length ? { id: { in: c.saleIds } } : null, delivery: c.deliveryIds.length ? { id: { in: c.deliveryIds } } : null };
  if (c.mode === "range") {
    const createdAt = pktRange(c.from, c.to);
    const branch = c.branchId ? { branchId: c.branchId } : {};
    return { sale: c.sales ? { createdAt, ...branch } : null, delivery: c.deliveries ? { createdAt, ...branch } : null };
  }
  return { sale: {}, delivery: {} };
}

export type CleanupPreview = {
  sales: number;
  deliveries: number;
  saleItems: number;
  payments: number;
  refunds: number;
  edits: number;
  linkedMovements: number;
  stockHistory: number;
  salesValue: string;
  deliveriesValue: string;
  first: string | null;
  last: string | null;
  saleNos: string[];
  orderNos: string[];
};

const SAMPLE = 60;

/** Exactly what a clean-up would delete. Nothing is changed. */
export async function previewCleanup(actor: Actor, input: unknown): Promise<{ ok: true; preview: CleanupPreview } | { ok: false; error: string }> {
  if (!can(actor, "data.manage")) return { ok: false, error: "Only the Super Admin can manage data." };
  const parsed = cleanupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose what to delete." };
  const c = parsed.data;
  if (c.mode === "range" && c.from > c.to) return { ok: false, error: "The start date is after the end date." };
  if (c.mode === "range" && !c.sales && !c.deliveries) return { ok: false, error: "Tick sales, delivery orders or both." };
  const w = whereFor(c);
  const none = { id: "__none__" };
  const sw = w.sale ?? none;
  const dw = w.delivery ?? none;
  const [sales, deliveries, saleItems, payments, refunds, sEdits, dEdits, sMov, dMov, rMov, sAgg, dAgg, sFirst, sLast, dFirst, dLast, saleNos, orderNos, stockHistory] = await Promise.all([
    db.sale.count({ where: sw }),
    db.deliveryOrder.count({ where: dw }),
    db.saleItem.count({ where: { sale: sw } }),
    db.payment.count({ where: { sale: sw } }),
    db.refund.count({ where: { sale: sw } }),
    db.invoiceEdit.count({ where: { sale: sw } }),
    db.invoiceEdit.count({ where: { deliveryOrder: dw } }),
    db.stockMovement.count({ where: { sale: sw } }),
    db.stockMovement.count({ where: { deliveryOrder: dw } }),
    db.stockMovement.count({ where: { returnOf: sw } }),
    db.sale.aggregate({ where: { ...sw, status: { not: "VOIDED" } }, _sum: { grandTotal: true, refundedTotal: true } }),
    db.deliveryOrder.aggregate({ where: { ...dw, status: { not: "CANCELLED" } }, _sum: { grandTotal: true } }),
    db.sale.findFirst({ where: sw, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    db.sale.findFirst({ where: sw, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    db.deliveryOrder.findFirst({ where: dw, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    db.deliveryOrder.findFirst({ where: dw, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    db.sale.findMany({ where: sw, orderBy: { createdAt: "asc" }, take: SAMPLE, select: { receiptNo: true } }),
    db.deliveryOrder.findMany({ where: dw, orderBy: { createdAt: "asc" }, take: SAMPLE, select: { orderNo: true } }),
    c.mode === "all" && c.clearStockHistory ? db.stockMovement.count() : Promise.resolve(0),
  ]);
  const dates = [sFirst?.createdAt, sLast?.createdAt, dFirst?.createdAt, dLast?.createdAt].filter((x): x is Date => !!x).sort((a, b) => a.getTime() - b.getTime());
  return {
    ok: true,
    preview: {
      sales,
      deliveries,
      saleItems,
      payments,
      refunds,
      edits: sEdits + dEdits,
      linkedMovements: sMov + dMov + rMov,
      stockHistory,
      salesValue: d(sAgg._sum.grandTotal).minus(d(sAgg._sum.refundedTotal)).toFixed(2),
      deliveriesValue: d(dAgg._sum.grandTotal).toFixed(2),
      first: dates[0]?.toISOString() ?? null,
      last: dates.at(-1)?.toISOString() ?? null,
      saleNos: saleNos.map((s) => s.receiptNo),
      orderNos: orderNos.map((o) => o.orderNo),
    },
  };
}

export const CONFIRM_TEXT = { selected: "DELETE", range: "DELETE", all: "DELETE ALL DATA" } as const;

const confirmSchema = z.object({
  text: z.string(),
  password: z.string().min(1, "Enter your password."),
  backupTaken: z.literal(true, { error: "Download the backup first and tick the box." }),
  expectSales: z.number().int().min(0),
  expectDeliveries: z.number().int().min(0),
});

/**
 * Deletes what previewCleanup showed — only if the counts still match (nothing new slipped in), the typed
 * confirmation is exact and the admin's password is correct. Logged in the audit log.
 */
export async function runCleanup(actor: Actor, input: unknown, confirm: unknown): Promise<{ ok: true; deleted: { sales: number; deliveries: number; stockHistory: number } } | { ok: false; error: string }> {
  if (!can(actor, "data.manage")) return { ok: false, error: "Only the Super Admin can manage data." };
  const parsed = cleanupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose what to delete." };
  const conf = confirmSchema.safeParse(confirm);
  if (!conf.success) return { ok: false, error: conf.error.issues[0]?.message ?? "Confirm the deletion." };
  const c = parsed.data;
  const k = conf.data;
  if (k.text.trim() !== CONFIRM_TEXT[c.mode]) return { ok: false, error: `Type ${CONFIRM_TEXT[c.mode]} exactly to confirm.` };
  const me = await db.user.findUnique({ where: { id: actor.id }, select: { passwordHash: true, username: true } });
  if (!me || !(await verifyPassword(me.passwordHash, k.password))) return { ok: false, error: "Wrong password." };
  const w = whereFor(c);

  return db.$transaction(
    async (tx) => {
      const sales = w.sale ? await tx.sale.findMany({ where: w.sale, select: { id: true, receiptNo: true } }) : [];
      const deliveries = w.delivery ? await tx.deliveryOrder.findMany({ where: w.delivery, select: { id: true, orderNo: true } }) : [];
      if (sales.length !== k.expectSales || deliveries.length !== k.expectDeliveries) return { ok: false as const, error: "The records changed since the preview. Preview again." };
      if (!sales.length && !deliveries.length && !(c.mode === "all" && c.clearStockHistory)) return { ok: false as const, error: "Nothing to delete." };
      const sIds = sales.map((s) => s.id);
      const dIds = deliveries.map((o) => o.id);
      let stockHistory = 0;
      if (c.mode === "all" && c.clearStockHistory) {
        // Current stock levels (BranchStock) stay as they are; only the history rows go.
        stockHistory = (await tx.stockMovement.deleteMany({})).count;
        await tx.stockTransfer.deleteMany({});
      }
      if (sIds.length) {
        await tx.stockMovement.updateMany({ where: { saleId: { in: sIds } }, data: { saleId: null } });
        await tx.stockMovement.updateMany({ where: { returnOfSaleId: { in: sIds } }, data: { returnOfSaleId: null } });
        await tx.printJob.deleteMany({ where: { saleId: { in: sIds } } });
        await tx.refund.deleteMany({ where: { saleId: { in: sIds } } });
        await tx.payment.deleteMany({ where: { saleId: { in: sIds } } });
        await tx.saleItem.deleteMany({ where: { saleId: { in: sIds } } });
        await tx.sale.deleteMany({ where: { id: { in: sIds } } }); // invoice edit history goes with the invoice
      }
      if (dIds.length) {
        await tx.stockMovement.updateMany({ where: { deliveryOrderId: { in: dIds } }, data: { deliveryOrderId: null } });
        await tx.deliveryOrder.deleteMany({ where: { id: { in: dIds } } }); // items and edit history cascade
      }
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: c.mode === "all" ? "data.delete_all" : "data.delete",
          entityType: "Data",
          metadata: {
            mode: c.mode,
            ...(c.mode === "range" && { from: c.from, to: c.to, branchId: c.branchId }),
            sales: sales.length,
            deliveries: deliveries.length,
            stockHistory,
            receiptNos: sales.slice(0, 200).map((s) => s.receiptNo),
            orderNos: deliveries.slice(0, 200).map((o) => o.orderNo),
          },
        },
      });
      return { ok: true as const, deleted: { sales: sales.length, deliveries: deliveries.length, stockHistory } };
    },
    { timeout: 120_000 },
  );
}

/** Row counts for the data page. */
export async function dataCounts() {
  const [sales, saleItems, payments, refunds, deliveries, edits, movements, transfers, audit, users, branches, products, categories, oldest] = await Promise.all([
    db.sale.count(),
    db.saleItem.count(),
    db.payment.count(),
    db.refund.count(),
    db.deliveryOrder.count(),
    db.invoiceEdit.count(),
    db.stockMovement.count(),
    db.stockTransfer.count(),
    db.auditLog.count(),
    db.user.count(),
    db.branch.count(),
    db.product.count(),
    db.category.count(),
    db.sale.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
  ]);
  const [accounts, accountOrders, accountPayments, tickets] = await Promise.all([db.businessAccount.count(), db.accountOrder.count(), db.accountPayment.count(), db.orderTicket.count()]);
  return { sales, saleItems, payments, refunds, deliveries, edits, movements, transfers, audit, users, branches, products, categories, accounts, accountOrders, accountPayments, tickets, oldest: oldest?.createdAt ?? null };
}
