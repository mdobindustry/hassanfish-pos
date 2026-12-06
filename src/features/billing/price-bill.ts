import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { d, money } from "@/lib/calculations/money";
import { getSettings } from "@/features/settings/queries";
import { computeBill, validQuantity, type BillDiscount, type BillTotals } from "./calc";
import { effectivePrice } from "./catalog";
import { soldOutToday } from "@/features/menu/queries";
import { formatQty } from "@/lib/calculations/money";
import { UNIT_LABEL } from "@/features/catalog/schema";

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
  /** New bills only (not invoice corrections or offline sales that already happened): refuse items marked
   *  "not available today" on the Daily Menu and, when Settings say so, quantities above the branch stock. */
  opts: { newSale?: boolean } = {},
): Promise<{ ok: true; lines: PricedLine[]; totals: BillTotals } | { ok: false; error: string }> {
  // Load products/variants/branch overrides for every line.
  const productIds = [...new Set(input.map((l) => l.productId))];
  const [products, overrides, settings, soldOut] = await Promise.all([
    db.product.findMany({ where: { id: { in: productIds } }, include: { variants: true, category: { select: { isActive: true } } } }),
    db.branchPrice.findMany({ where: { branchId, productId: { in: productIds } } }),
    getSettings(),
    opts.newSale ? soldOutToday(productIds) : Promise.resolve(new Map<string, string>()),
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
    if (soldOut.has(`${p.id}|${v?.id ?? ""}`)) return { ok: false as const, error: `“${v ? `${p.name} — ${v.name}` : p.name}” is not available today (Daily Menu). Remove it from the bill.` };
    const qty = validQuantity(l.quantity, p.allowDecimal);
    if (!qty) return { ok: false as const, error: `“${p.name}”: invalid quantity ${l.quantity}.` };
    let price = effectivePrice({ branch: o, variant: v, product: p });
    if (price === null) {
      if (!l.openPrice || !/^\d{1,9}(\.\d{1,2})?$/.test(l.openPrice) || !d(l.openPrice).greaterThan(0)) return { ok: false as const, error: `“${p.name}”: enter the price.` };
      price = money(l.openPrice).toFixed(2);
    }
    lines.push({ productId: p.id, variantId: v?.id ?? null, name: v ? `${p.name} — ${v.name}` : p.name, nameUr: p.nameUr, unit: p.unit, unitLabel: p.unit === "CUSTOM" ? p.unitLabel : null, quantity: qty, unitPrice: price });
  }

  if (opts.newSale && settings.blockSaleBeyondStock) {
    const want = new Map<string, { line: PricedLine; qty: ReturnType<typeof d> }>();
    for (const l of lines) {
      const k = `${l.productId}|${l.variantId ?? ""}`;
      const w = want.get(k);
      want.set(k, { line: l, qty: (w?.qty ?? d(0)).plus(l.quantity) });
    }
    const stock = await db.branchStock.findMany({ where: { branchId, productId: { in: productIds } }, select: { productId: true, variantKey: true, quantity: true } });
    for (const r of stock) {
      const w = want.get(`${r.productId}|${r.variantKey}`);
      if (!w || !w.qty.greaterThan(r.quantity.toString())) continue;
      const left = d(r.quantity.toString());
      const unit = w.line.unit === "CUSTOM" ? (w.line.unitLabel ?? "") : UNIT_LABEL[w.line.unit];
      return { ok: false as const, error: left.greaterThan(0) ? `“${w.line.name}”: only ${formatQty(left)}${unit ? ` ${unit}` : ""} left in stock.` : `“${w.line.name}” is out of stock.` };
    }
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
