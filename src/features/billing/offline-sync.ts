import "server-only";
import { applyMovements, soldLines } from "@/features/inventory/ledger";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { d, money } from "@/lib/calculations/money";
import { getSettings } from "@/features/settings/queries";
import { nextReceiptNo } from "@/features/sales/receipt-number";
import { computeBill, settle, validQuantity } from "./calc";
import { effectivePrice } from "./catalog";
import type { SaleSummary } from "./checkout";
import { PAYMENT_METHODS } from "@/lib/payment-methods";

const priceRe = /^\d{1,9}(\.\d{1,2})?$/;
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 30;
const CLOCK_SKEW_MS = 1000 * 60 * 10;

/** A sale finished on a device without internet, sent when the connection is back. */
export const offlineSaleSchema = z.object({
  /** Client-generated UUID; also the idempotency key, so a sale is never stored twice. */
  id: z.string().uuid(),
  branchId: z.string().min(1),
  /** When the sale happened on the device (ISO). */
  soldAt: z.string().datetime({ offset: true }),
  lines: z
    .array(
      z.object({
        productId: z.string().min(1),
        variantId: z.string().nullable(),
        quantity: z.string().max(12),
        /** The unit price the customer was charged on the device. */
        unitPrice: z.string().regex(priceRe, "Invalid price"),
      }),
    )
    .min(1)
    .max(200),
  discount: z.object({ type: z.enum(["AMOUNT", "PERCENT"]), value: z.string().max(14) }).nullable(),
  /** Tax and rounding the device used, so the stored total is exactly what was charged. */
  taxPercent: z.number().min(0).max(50),
  rounding: z.enum(["NONE", "NEAREST_1", "NEAREST_5", "NEAREST_10"]),
  payments: z
    .array(z.object({ method: z.enum(PAYMENT_METHODS), amount: z.string().max(14), reference: z.string().trim().max(60).optional() }))
    .min(1)
    .max(6),
  /** Total shown to the customer on the device. */
  grandTotal: z.string().regex(priceRe),
});
export type OfflineSaleInput = z.infer<typeof offlineSaleSchema>;

export type SyncResult = { ok: true; sale: SaleSummary } | { ok: false; error: string; retryable: boolean };

/**
 * Stores an offline sale. Unlike the online checkout, the device's prices are used (the customer
 * already paid them), but every difference from today's price is recorded on the sale and in the
 * audit log for the manager to review. Permissions, discount limits, quantities and payments are
 * checked exactly like online. Idempotent on `id`.
 */
export async function syncOfflineSale(actor: Actor, input: unknown, now = new Date()): Promise<SyncResult> {
  const parsed = offlineSaleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, retryable: false, error: parsed.error.issues[0]?.message ?? "Invalid sale." };
  const s = parsed.data;

  const existing = await db.sale.findUnique({ where: { idempotencyKey: s.id } });
  if (existing) {
    if (existing.cashierId !== actor.id) return { ok: false, retryable: false, error: "This sale id belongs to another user." };
    return { ok: true, sale: toSummary(existing, true) };
  }
  if (!can(actor, "pos.sell", { branchId: s.branchId })) return { ok: false, retryable: false, error: "You are not allowed to sell in this branch any more. Ask a manager." };

  const soldAt = new Date(s.soldAt);
  if (soldAt.getTime() > now.getTime() + CLOCK_SKEW_MS) return { ok: false, retryable: false, error: "The sale time is in the future. Check the device clock." };
  if (now.getTime() - soldAt.getTime() > MAX_AGE_MS) return { ok: false, retryable: false, error: "The sale is older than 30 days and needs a manager." };

  const productIds = [...new Set(s.lines.map((l) => l.productId))];
  const [products, overrides, settings] = await Promise.all([
    db.product.findMany({ where: { id: { in: productIds } }, include: { variants: true } }),
    db.branchPrice.findMany({ where: { branchId: s.branchId, productId: { in: productIds } } }),
    getSettings(),
  ]);
  const ov = new Map(overrides.map((o) => [`${o.productId}|${o.variantKey}`, o]));
  const mismatches: { name: string; charged: string; current: string | null }[] = [];
  const lines: { productId: string; variantId: string | null; name: string; nameUr: string | null; unit: Prisma.SaleItemCreateManySaleInput["unit"]; unitLabel: string | null; quantity: string; unitPrice: string }[] = [];
  for (const l of s.lines) {
    // The item was on sale on the device; it may have been archived since. It must still exist.
    const p = products.find((x) => x.id === l.productId);
    if (!p) return { ok: false, retryable: false, error: "A product on this sale no longer exists." };
    const v = l.variantId ? p.variants.find((x) => x.id === l.variantId) : null;
    if (l.variantId && !v) return { ok: false, retryable: false, error: `“${p.name}”: that option no longer exists.` };
    const q = validQuantity(l.quantity, p.allowDecimal);
    if (!q) return { ok: false, retryable: false, error: `“${p.name}”: invalid quantity ${l.quantity}.` };
    const unitPrice = money(l.unitPrice);
    if (!unitPrice.greaterThan(0)) return { ok: false, retryable: false, error: `“${p.name}”: invalid price.` };
    const current = effectivePrice({ branch: ov.get(`${p.id}|${v?.id ?? ""}`), variant: v, product: p });
    const name = v ? `${p.name} — ${v.name}` : p.name;
    if (current !== null && !d(current).equals(unitPrice)) mismatches.push({ name, charged: unitPrice.toFixed(2), current: d(current).toFixed(2) });
    lines.push({ productId: p.id, variantId: v?.id ?? null, name, nameUr: p.nameUr, unit: p.unit, unitLabel: p.unit === "CUSTOM" ? p.unitLabel : null, quantity: q, unitPrice: unitPrice.toFixed(2) });
  }

  const totals = computeBill(lines, s.discount, { taxPercent: s.taxPercent, rounding: s.rounding });
  if (!totals.grandTotal.equals(money(s.grandTotal))) return { ok: false, retryable: false, error: `Totals do not match (device ${s.grandTotal}, calculated ${totals.grandTotal.toFixed(2)}).` };
  if (totals.discount.greaterThan(0)) {
    if (!can(actor, "discount.apply")) return { ok: false, retryable: false, error: "Discount not allowed for this account." };
    if (!can(actor, "discount.override")) {
      const pct = totals.subtotal.isZero() ? d(0) : totals.discount.times(100).dividedBy(totals.subtotal);
      if (pct.greaterThan(settings.cashierMaxDiscountPercent)) return { ok: false, retryable: false, error: `Discount above ${settings.cashierMaxDiscountPercent}% needs a manager.` };
    }
  }
  const pay = settle(totals.grandTotal, s.payments);
  if (!pay.ok) return { ok: false, retryable: false, error: pay.reason };

  const settingsDiffer = s.taxPercent !== settings.taxPercent || s.rounding !== settings.rounding;
  const note = [
    "Sold offline",
    mismatches.length ? `price differs from current for: ${mismatches.map((m) => `${m.name} (${m.charged} vs ${m.current})`).join("; ")}` : "",
    settingsDiffer ? "tax/rounding differ from current settings" : "",
  ]
    .filter(Boolean)
    .join(" — ")
    .slice(0, 500);

  try {
    const sale = await db.$transaction(async (tx) => {
      const receiptNo = await nextReceiptNo(tx, s.branchId);
      const shift = await tx.cashierShift.findFirst({ where: { userId: actor.id, branchId: s.branchId, openedAt: { lte: soldAt }, OR: [{ closedAt: null }, { closedAt: { gte: soldAt } }] }, select: { id: true } });
      const row = await tx.sale.create({
        data: {
          receiptNo,
          idempotencyKey: s.id,
          branchId: s.branchId,
          cashierId: actor.id,
          shiftId: shift?.id ?? null,
          subtotal: totals.subtotal.toFixed(2),
          discountTotal: totals.discount.toFixed(2),
          taxTotal: totals.tax.toFixed(2),
          rounding: totals.rounding.toFixed(2),
          grandTotal: totals.grandTotal.toFixed(2),
          amountPaid: pay.paid.toFixed(2),
          changeDue: pay.change.toFixed(2),
          note,
          offline: true,
          syncedAt: now,
          createdAt: soldAt,
          items: { createMany: { data: lines.map((l, i) => ({ ...l, lineTotal: totals.lineTotals[i].toFixed(2), sortOrder: i })) } },
          payments: { createMany: { data: s.payments.map((p) => ({ method: p.method, amount: money(p.amount).toFixed(2), reference: p.reference || null, createdAt: soldAt })) } },
        },
      });
      // Stock leaves the branch with the sale (once: the sale is created once per id).
      await applyMovements(tx, { branchId: s.branchId, actorId: actor.id, type: "SALE", saleId: row.id, at: soldAt }, soldLines(lines, -1));
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: "sale.sync_offline",
          entityType: "Sale",
          entityId: row.id,
          branchId: s.branchId,
          metadata: { receiptNo, soldAt: s.soldAt, total: row.grandTotal.toFixed(2), priceMismatches: mismatches, settingsDiffer },
        },
      });
      return row;
    });
    return { ok: true, sale: toSummary(sale) };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const row = await db.sale.findUnique({ where: { idempotencyKey: s.id } });
      if (row && row.cashierId === actor.id) return { ok: true, sale: toSummary(row, true) };
    }
    if (e instanceof Error && e.message === "BRANCH_NOT_ACTIVE") return { ok: false, retryable: false, error: "This branch is not active." };
    throw e;
  }
}

function toSummary(s: { id: string; receiptNo: string; grandTotal: Prisma.Decimal; changeDue: Prisma.Decimal; createdAt: Date }, duplicate = false): SaleSummary {
  return { id: s.id, receiptNo: s.receiptNo, grandTotal: s.grandTotal.toFixed(2), changeDue: s.changeDue.toFixed(2), createdAt: s.createdAt.toISOString(), ...(duplicate && { duplicate }) };
}
