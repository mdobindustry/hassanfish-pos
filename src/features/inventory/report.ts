import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { d } from "@/lib/calculations/money";
import type { UnitKey } from "@/features/catalog/schema";

type Dec = ReturnType<typeof d>;
export type StockStatus = "OK" | "LOW" | "OUT" | "SHORT";

export type StockRow = {
  branchId: string;
  productId: string;
  variantId: string | null;
  key: string; // productId|variantKey
  name: string;
  code: string;
  categoryId: string | null;
  category: string;
  unit: UnitKey;
  unitLabel: string | null;
  /** In the selected period (all time if none). */
  opening: Dec;
  initial: Dec; // first-ever assignment, if it falls in the period
  additional: Dec; // later assignments in the period
  received: Dec;
  sold: Dec; // net: sales + deliveries − cancelled
  returned: Dec;
  adjusted: Dec; // signed
  closing: Dec;
  /** Stock right now. */
  current: Dec;
  totalReceived: Dec; // all time
  reorderLevel: Dec | null;
  status: StockStatus;
};

export type StockFilter = { branchIds: string[] | null; from?: Date; to?: Date; categoryId?: string; q?: string };

const SOLD = new Set(["SALE", "DELIVERY", "SALE_VOID", "DELIVERY_CANCEL", "SALE_EDIT", "DELIVERY_EDIT", "ACCOUNT_ORDER", "ACCOUNT_ORDER_CANCEL", "ACCOUNT_ORDER_EDIT"]);

export function stockStatus(current: Dec, reorder: Dec | null, totalReceived: Dec): StockStatus {
  if (current.lessThan(0)) return "SHORT";
  if (current.isZero()) return "OUT";
  const low = reorder ?? (totalReceived.greaterThan(0) ? totalReceived.times(0.1) : null);
  return low && current.lessThanOrEqualTo(low) ? "LOW" : "OK";
}

/**
 * Stock position per branch and item: what came in, what was sold, what is left.
 * Everything is summed from the movement history, so it always adds up: opening + received − sold + returned ± corrections = closing.
 */
export async function stockReport(f: StockFilter): Promise<StockRow[]> {
  const branchWhere = f.branchIds ? { branchId: { in: f.branchIds } } : {};
  const productWhere: Prisma.ProductWhereInput = {
    ...(f.categoryId && { categoryId: f.categoryId === "none" ? null : f.categoryId }),
    ...(f.q && { OR: [{ name: { contains: f.q, mode: "insensitive" } }, { code: { contains: f.q, mode: "insensitive" } }] }),
  };
  const filtered = !!(f.categoryId || f.q);
  const productIds = filtered ? (await db.product.findMany({ where: productWhere, select: { id: true } })).map((p) => p.id) : null;
  const itemWhere = { ...branchWhere, ...(productIds && { productId: { in: productIds } }) };
  const inPeriod = { ...(f.from && { gte: f.from }), ...(f.to && { lt: f.to }) };

  const [stock, period, before, allIn, firsts] = await Promise.all([
    db.branchStock.findMany({ where: itemWhere }),
    db.stockMovement.groupBy({ by: ["branchId", "productId", "variantKey", "type"], where: { ...itemWhere, ...((f.from || f.to) && { createdAt: inPeriod }) }, _sum: { quantity: true } }),
    f.from ? db.stockMovement.groupBy({ by: ["branchId", "productId", "variantKey"], where: { ...itemWhere, createdAt: { lt: f.from } }, _sum: { quantity: true } }) : Promise.resolve([]),
    db.stockMovement.groupBy({ by: ["branchId", "productId", "variantKey"], where: { ...itemWhere, type: "TRANSFER_IN" }, _sum: { quantity: true } }),
    db.$queryRaw<{ branchId: string; productId: string; variantKey: string; quantity: Prisma.Decimal; createdAt: Date }[]>`
      SELECT DISTINCT ON ("branchId", "productId", "variantKey") "branchId", "productId", "variantKey", "quantity", "createdAt"
      FROM "StockMovement" WHERE "type" = 'TRANSFER_IN'
      ${f.branchIds ? Prisma.sql`AND "branchId" IN (${Prisma.join(f.branchIds.length ? f.branchIds : ["-"])})` : Prisma.empty}
      ORDER BY "branchId", "productId", "variantKey", "createdAt", "id"`,
  ]);

  const k = (b: string, p: string, v: string) => `${b}|${p}|${v}`;
  type Acc = { opening: Dec; initial: Dec; additional: Dec; received: Dec; sold: Dec; returned: Dec; adjusted: Dec; net: Dec };
  const acc = new Map<string, Acc>();
  const get = (key: string) => {
    let a = acc.get(key);
    if (!a) acc.set(key, (a = { opening: d(0), initial: d(0), additional: d(0), received: d(0), sold: d(0), returned: d(0), adjusted: d(0), net: d(0) }));
    return a;
  };
  for (const s of stock) get(k(s.branchId, s.productId, s.variantKey));
  for (const b of before) get(k(b.branchId, b.productId, b.variantKey)).opening = d(b._sum.quantity?.toString() ?? 0);
  for (const m of period) {
    const a = get(k(m.branchId, m.productId, m.variantKey));
    const q = d(m._sum.quantity?.toString() ?? 0);
    a.net = a.net.plus(q);
    if (m.type === "TRANSFER_IN") a.received = a.received.plus(q);
    else if (SOLD.has(m.type)) a.sold = a.sold.minus(q);
    else if (m.type === "RETURN") a.returned = a.returned.plus(q);
    else a.adjusted = a.adjusted.plus(q);
  }
  const first = new Map(firsts.map((x) => [k(x.branchId, x.productId, x.variantKey), x]));
  const totalIn = new Map(allIn.map((x) => [k(x.branchId, x.productId, x.variantKey), d(x._sum.quantity?.toString() ?? 0)]));
  const stockBy = new Map(stock.map((s) => [k(s.branchId, s.productId, s.variantKey), s]));

  const ids = [...new Set([...acc.keys()].map((x) => x.split("|")[1]))];
  const products = await db.product.findMany({ where: { id: { in: ids } }, include: { category: { select: { name: true } }, variants: { select: { id: true, name: true } } } });
  const pBy = new Map(products.map((p) => [p.id, p]));

  const rows: StockRow[] = [];
  for (const [key, a] of acc) {
    const [branchId, productId, variantKey] = key.split("|");
    const p = pBy.get(productId);
    if (!p) continue;
    const v = variantKey ? p.variants.find((x) => x.id === variantKey) : null;
    const f1 = first.get(key);
    const firstInPeriod = f1 && (!f.from || f1.createdAt >= f.from) && (!f.to || f1.createdAt < f.to);
    const initial = firstInPeriod ? d(f1.quantity.toString()) : d(0);
    const s = stockBy.get(key);
    const current = d(s?.quantity.toString() ?? 0);
    const totalReceived = totalIn.get(key) ?? d(0);
    const reorder = s?.reorderLevel != null ? d(s.reorderLevel.toString()) : null;
    rows.push({
      branchId,
      productId,
      variantId: variantKey || null,
      key: `${productId}|${variantKey}`,
      name: v ? `${p.name} — ${v.name}` : p.name,
      code: p.code,
      categoryId: p.categoryId,
      category: p.category?.name ?? "Uncategorised",
      unit: p.unit,
      unitLabel: p.unitLabel,
      opening: a.opening,
      initial,
      additional: a.received.minus(initial),
      received: a.received,
      sold: a.sold,
      returned: a.returned,
      adjusted: a.adjusted,
      closing: a.opening.plus(a.net),
      current,
      totalReceived,
      reorderLevel: reorder,
      status: stockStatus(current, reorder, totalReceived),
    });
  }
  return rows.sort((x, y) => x.category.localeCompare(y.category) || x.name.localeCompare(y.name));
}

/** Category totals, per unit (kg and pieces are never added together). */
export function byCategory(rows: StockRow[]) {
  const m = new Map<string, { category: string; unit: UnitKey; unitLabel: string | null; items: number; received: Dec; sold: Dec; closing: Dec; current: Dec; low: number }>();
  for (const r of rows) {
    const key = `${r.category}|${r.unit}|${r.unitLabel ?? ""}`;
    let c = m.get(key);
    if (!c) m.set(key, (c = { category: r.category, unit: r.unit, unitLabel: r.unitLabel, items: 0, received: d(0), sold: d(0), closing: d(0), current: d(0), low: 0 }));
    c.items++;
    c.received = c.received.plus(r.received);
    c.sold = c.sold.plus(r.sold);
    c.closing = c.closing.plus(r.closing);
    c.current = c.current.plus(r.current);
    if (r.status !== "OK") c.low++;
  }
  return [...m.values()].sort((a, b) => a.category.localeCompare(b.category));
}

/** Period presets in Pakistan time: today, last 7 days, this month, or custom from/to (YYYY-MM-DD, inclusive). */
export function periodRange(period: string | undefined, from?: string, to?: string): { from?: Date; to?: Date; label: string } {
  const PKT = 5 * 3600_000;
  const day = (s: string) => {
    const [y, mo, dd] = s.split("-").map(Number);
    return new Date(Date.UTC(y, mo - 1, dd) - PKT);
  };
  const now = new Date();
  const local = new Date(now.getTime() + PKT);
  const today = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - PKT);
  const DAY = 86400_000;
  if (period === "today") return { from: today, to: new Date(today.getTime() + DAY), label: "Today" };
  if (period === "week") return { from: new Date(today.getTime() - 6 * DAY), to: new Date(today.getTime() + DAY), label: "Last 7 days" };
  if (period === "month") return { from: new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - PKT), to: new Date(today.getTime() + DAY), label: "This month" };
  const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (ok(from) || ok(to)) return { from: ok(from) ? day(from!) : undefined, to: ok(to) ? new Date(day(to!).getTime() + DAY) : undefined, label: `${ok(from) ? from : "start"} → ${ok(to) ? to : "today"}` };
  return { label: "All time" };
}
