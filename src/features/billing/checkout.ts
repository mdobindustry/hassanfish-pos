import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { d, money } from "@/lib/calculations/money";
import { nextReceiptNo } from "@/features/sales/receipt-number";
import { settle } from "./calc";
import { priceBill } from "./price-bill";
import { applyMovements, soldLines } from "@/features/inventory/ledger";
import { PAYMENT_METHODS } from "@/lib/payment-methods";
import { claimTicket } from "@/features/orders/service";

export const checkoutSchema = z.object({
  idempotencyKey: z.string().uuid(),
  lines: z
    .array(
      z.object({
        productId: z.string().min(1),
        variantId: z.string().nullable(),
        quantity: z.string().max(12),
        /** Only used for items without a price (entered at the till). */
        openPrice: z.string().max(14).nullable(),
      }),
    )
    .min(1, "The bill is empty.")
    .max(200),
  discount: z.object({ type: z.enum(["AMOUNT", "PERCENT"]), value: z.string().max(14) }).nullable(),
  payments: z
    .array(z.object({ method: z.enum(PAYMENT_METHODS), amount: z.string().max(14), reference: z.string().trim().max(60).optional() }))
    .min(1)
    .max(6),
  note: z.string().trim().max(200).optional(),
  /** The total the customer was shown. If prices changed meanwhile, the sale is refused instead of charging a different amount. */
  expectedTotal: z.string().max(16).optional(),
  /** Waiting order (from an order taker) that this bill settles. */
  ticketId: z.string().max(40).optional(),
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;

export type SaleSummary = { id: string; receiptNo: string; grandTotal: string; changeDue: string; createdAt: string; duplicate?: boolean };
export type CheckoutResult = { ok: true; sale: SaleSummary } | { ok: false; error: string; pricesChanged?: boolean };

const summary = (s: { id: string; receiptNo: string; grandTotal: Prisma.Decimal; changeDue: Prisma.Decimal; createdAt: Date }, duplicate = false): SaleSummary => ({
  id: s.id,
  receiptNo: s.receiptNo,
  grandTotal: s.grandTotal.toFixed(2),
  changeDue: s.changeDue.toFixed(2),
  createdAt: s.createdAt.toISOString(),
  ...(duplicate && { duplicate }),
});

/**
 * Finalizes a sale. Everything is recomputed from the database; the client's numbers are only
 * quantities, open prices and tendered payments. The same idempotency key always returns the same
 * sale (double taps, retries after a dropped connection, page refresh during save).
 */
export async function checkout(actor: Actor, branchId: string, input: unknown): Promise<CheckoutResult> {
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid bill." };
  const b = parsed.data;
  if (!can(actor, "pos.sell", { branchId })) return { ok: false, error: "You cannot sell in this branch." };

  const existing = await db.sale.findUnique({ where: { idempotencyKey: b.idempotencyKey } });
  if (existing) {
    if (existing.cashierId !== actor.id || existing.branchId !== branchId) return { ok: false, error: "This bill reference belongs to another till. Start a new bill." };
    return { ok: true, sale: summary(existing, true) };
  }

  const priced = await priceBill(actor, branchId, b.lines, b.discount, { newSale: true });
  if (!priced.ok) return { ok: false, error: priced.error };
  const { lines, totals } = priced;
  if (b.expectedTotal !== undefined && !d(b.expectedTotal).equals(totals.grandTotal)) {
    return { ok: false, pricesChanged: true, error: `Prices were updated while this bill was open. New total: Rs ${totals.grandTotal.toFixed(2)}. Check the bill and take payment again.` };
  }
  const pay = settle(totals.grandTotal, b.payments);
  if (!pay.ok) return { ok: false, error: pay.reason };

  try {
    const sale = await db.$transaction(async (tx) => {
      const receiptNo = await nextReceiptNo(tx, branchId);
      const shift = await tx.cashierShift.findFirst({ where: { userId: actor.id, branchId, status: "OPEN" }, select: { id: true } });
      const s = await tx.sale.create({
        data: {
          receiptNo,
          idempotencyKey: b.idempotencyKey,
          branchId,
          cashierId: actor.id,
          shiftId: shift?.id ?? null,
          subtotal: totals.subtotal.toFixed(2),
          discountTotal: totals.discount.toFixed(2),
          taxTotal: totals.tax.toFixed(2),
          rounding: totals.rounding.toFixed(2),
          grandTotal: totals.grandTotal.toFixed(2),
          amountPaid: pay.paid.toFixed(2),
          changeDue: pay.change.toFixed(2),
          note: b.note || null,
          items: { createMany: { data: lines.map((l, i) => ({ ...l, lineTotal: totals.lineTotals[i].toFixed(2), sortOrder: i })) } },
          payments: { createMany: { data: b.payments.map((p) => ({ method: p.method, amount: money(p.amount).toFixed(2), reference: p.reference || null })) } },
        },
      });
      // Stock leaves the branch with the sale (once: the sale is created once per idempotency key).
      await applyMovements(tx, { branchId, actorId: actor.id, type: "SALE", saleId: s.id }, soldLines(lines, -1));
      if (b.ticketId) await claimTicket(tx, b.ticketId, branchId, actor.id, { saleId: s.id });
      await tx.auditLog.create({
        data: { actorId: actor.id, action: "sale.create", entityType: "Sale", entityId: s.id, branchId, metadata: { receiptNo, total: s.grandTotal.toFixed(2), discount: totals.discount.toFixed(2), lines: lines.length } },
      });
      return s;
    });
    return { ok: true, sale: summary(sale) };
  } catch (e) {
    // Two requests with the same key raced: the loser returns the winner's sale.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const s = await db.sale.findUnique({ where: { idempotencyKey: b.idempotencyKey } });
      if (s && s.cashierId === actor.id) return { ok: true, sale: summary(s, true) };
    }
    if (e instanceof Error && e.message === "BRANCH_NOT_ACTIVE") return { ok: false, error: "This branch is not active." };
    if (e instanceof Error && e.message === "TICKET_TAKEN") return { ok: false, error: "This order was already billed (or cancelled) on another till. Nothing was saved. Start a new bill." };
    throw e;
  }
}
