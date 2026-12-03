import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { d, money } from "@/lib/calculations/money";
import { getSettings } from "@/features/settings/queries";
import { nextReceiptNo } from "@/features/sales/receipt-number";
import { computeBill, settle, validQuantity } from "./calc";
import { effectivePrice } from "./catalog";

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
    .array(z.object({ method: z.enum(["CASH", "BANK_TRANSFER", "MOBILE_WALLET", "CARD", "OTHER"]), amount: z.string().max(14), reference: z.string().trim().max(60).optional() }))
    .min(1)
    .max(6),
  note: z.string().trim().max(200).optional(),
  /** The total the customer was shown. If prices changed meanwhile, the sale is refused instead of charging a different amount. */
  expectedTotal: z.string().max(16).optional(),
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

  // Load products/variants/branch overrides for every line.
  const productIds = [...new Set(b.lines.map((l) => l.productId))];
  const [products, overrides, settings] = await Promise.all([
    db.product.findMany({ where: { id: { in: productIds } }, include: { variants: true, category: { select: { isActive: true } } } }),
    db.branchPrice.findMany({ where: { branchId, productId: { in: productIds } } }),
    getSettings(),
  ]);
  const ov = new Map(overrides.map((o) => [`${o.productId}|${o.variantKey}`, o]));

  const lines: { productId: string; variantId: string | null; name: string; nameUr: string | null; unit: Prisma.SaleItemCreateManySaleInput["unit"]; unitLabel: string | null; quantity: string; unitPrice: string }[] = [];
  for (const l of b.lines) {
    const p = products.find((x) => x.id === l.productId);
    if (!p || !p.isActive || p.archivedAt || (p.category && !p.category.isActive)) return { ok: false, error: "An item on the bill is no longer on sale. Remove it and try again." };
    const v = l.variantId ? p.variants.find((x) => x.id === l.variantId) : null;
    if (l.variantId && (!v || !v.isActive)) return { ok: false, error: `“${p.name}”: that option is no longer on sale.` };
    if (!l.variantId && p.variants.some((x) => x.isActive)) return { ok: false, error: `“${p.name}”: choose an option.` };
    const o = ov.get(`${p.id}|${v?.id ?? ""}`);
    if (o && !o.isAvailable) return { ok: false, error: `“${p.name}” is marked unavailable at this branch.` };
    const qty = validQuantity(l.quantity, p.allowDecimal);
    if (!qty) return { ok: false, error: `“${p.name}”: invalid quantity ${l.quantity}.` };
    let price = effectivePrice({ branch: o, variant: v, product: p });
    if (price === null) {
      if (!l.openPrice || !/^\d{1,9}(\.\d{1,2})?$/.test(l.openPrice) || !d(l.openPrice).greaterThan(0)) return { ok: false, error: `“${p.name}”: enter the price.` };
      price = money(l.openPrice).toFixed(2);
    }
    lines.push({ productId: p.id, variantId: v?.id ?? null, name: v ? `${p.name} — ${v.name}` : p.name, nameUr: p.nameUr, unit: p.unit, unitLabel: p.unit === "CUSTOM" ? p.unitLabel : null, quantity: qty, unitPrice: price });
  }

  const totals = computeBill(lines, b.discount, { taxPercent: settings.taxPercent, rounding: settings.rounding });
  if (totals.discount.greaterThan(0)) {
    if (!can(actor, "discount.apply")) return { ok: false, error: "You are not allowed to give discounts." };
    if (!can(actor, "discount.override")) {
      const pct = totals.subtotal.isZero() ? d(0) : totals.discount.times(100).dividedBy(totals.subtotal);
      if (pct.greaterThan(settings.cashierMaxDiscountPercent)) return { ok: false, error: `Discount above ${settings.cashierMaxDiscountPercent}% needs a manager.` };
    }
  }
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
    throw e;
  }
}
