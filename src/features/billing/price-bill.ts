import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { d, money } from "@/lib/calculations/money";
import { getSettings } from "@/features/settings/queries";
import { computeBill, validQuantity, type BillDiscount, type BillTotals } from "./calc";
import { effectivePrice } from "./catalog";

export type PricedLine = { productId: string; variantId: string | null; name: string; nameUr: string | null; unit: Prisma.SaleItemCreateManySaleInput["unit"]; unitLabel: string | null; quantity: string; unitPrice: string };
export type LineInput = { productId: string; variantId: string | null; quantity: string; openPrice: string | null };

/**
 * Server-side pricing shared by till checkout and delivery orders: every line is re-priced from the
 * database for this branch (branch override → variant → product; open price only when there is none),
 * availability and quantities are validated, and the discount is checked against the actor's limits.
 */
export async function priceBill(
  actor: Actor,
  branchId: string,
  input: LineInput[],
  discount: BillDiscount,
): Promise<{ ok: true; lines: PricedLine[]; totals: BillTotals } | { ok: false; error: string }> {
  // Load products/variants/branch overrides for every line.
  const productIds = [...new Set(input.map((l) => l.productId))];
  const [products, overrides, settings] = await Promise.all([
    db.product.findMany({ where: { id: { in: productIds } }, include: { variants: true, category: { select: { isActive: true } } } }),
    db.branchPrice.findMany({ where: { branchId, productId: { in: productIds } } }),
    getSettings(),
  ]);
  const ov = new Map(overrides.map((o) => [`${o.productId}|${o.variantKey}`, o]));

  const lines: PricedLine[] = [];
  for (const l of input) {
    const p = products.find((x) => x.id === l.productId);
    if (!p || !p.isActive || p.archivedAt || (p.category && !p.category.isActive)) return { ok: false as const, error: "An item on the bill is no longer on sale. Remove it and try again." };
    const v = l.variantId ? p.variants.find((x) => x.id === l.variantId) : null;
    if (l.variantId && (!v || !v.isActive)) return { ok: false as const, error: `“${p.name}”: that option is no longer on sale.` };
    if (!l.variantId && p.variants.some((x) => x.isActive)) return { ok: false as const, error: `“${p.name}”: choose an option.` };
    const o = ov.get(`${p.id}|${v?.id ?? ""}`);
    if (o && !o.isAvailable) return { ok: false as const, error: `“${p.name}” is marked unavailable at this branch.` };
    const qty = validQuantity(l.quantity, p.allowDecimal);
    if (!qty) return { ok: false as const, error: `“${p.name}”: invalid quantity ${l.quantity}.` };
    let price = effectivePrice({ branch: o, variant: v, product: p });
    if (price === null) {
      if (!l.openPrice || !/^\d{1,9}(\.\d{1,2})?$/.test(l.openPrice) || !d(l.openPrice).greaterThan(0)) return { ok: false as const, error: `“${p.name}”: enter the price.` };
      price = money(l.openPrice).toFixed(2);
    }
    lines.push({ productId: p.id, variantId: v?.id ?? null, name: v ? `${p.name} — ${v.name}` : p.name, nameUr: p.nameUr, unit: p.unit, unitLabel: p.unit === "CUSTOM" ? p.unitLabel : null, quantity: qty, unitPrice: price });
  }

  const totals = computeBill(lines, discount, { taxPercent: settings.taxPercent, rounding: settings.rounding });
  if (totals.discount.greaterThan(0)) {
    if (!can(actor, "discount.apply")) return { ok: false as const, error: "You are not allowed to give discounts." };
    if (!can(actor, "discount.override")) {
      const pct = totals.subtotal.isZero() ? d(0) : totals.discount.times(100).dividedBy(totals.subtotal);
      if (pct.greaterThan(settings.cashierMaxDiscountPercent)) return { ok: false as const, error: `Discount above ${settings.cashierMaxDiscountPercent}% needs a manager.` };
    }
  }
  return { ok: true, lines, totals };
}
