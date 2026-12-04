import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { d, Decimal } from "@/lib/calculations/money";
import { serviceName } from "@/features/delivery/schema";

/**
 * Sales, payment, product and delivery figures for a period, from the recorded transactions.
 *
 * Rules (so every number can be traced back):
 * - In-store bills count unless VOIDED (cancelled). Delivery orders count unless CANCELLED.
 * - Bills are paid in full at the till. Money received per method = payments − change (cash) − refunds (by refund date).
 * - Delivery products are "received" when the order's payment status is PAID (advance payment, cash at shop,
 *   or cash on delivery marked "cash received"); otherwise they are outstanding.
 * - Delivery fares belong to the rider: shown separately, never added to sales or revenue.
 * - Product amounts include each bill's discount/tax/rounding in proportion, so they add up to the sales total.
 */

type Key = string;
const Z = () => d(0);
const num = (v: unknown) => d(v === null || v === undefined ? 0 : String(v));
const int = (v: unknown) => Number(v ?? 0);

export type DeliveryGroup = { orders: number; amount: Decimal; fare: Decimal; collect: Decimal };
const dg = (): DeliveryGroup => ({ orders: 0, amount: Z(), fare: Z(), collect: Z() });
const addDg = (a: DeliveryGroup, b: DeliveryGroup) => {
  a.orders += b.orders;
  a.amount = a.amount.plus(b.amount);
  a.fare = a.fare.plus(b.fare);
  a.collect = a.collect.plus(b.collect);
};

export type Figures = {
  bills: number;
  billsAmount: Decimal;
  voided: number;
  voidedAmount: Decimal;
  returned: number;
  refundAmount: Decimal;
  deliveries: DeliveryGroup;
  cancelledDeliveries: DeliveryGroup;
  cod: DeliveryGroup; // cash-on-delivery orders (not cancelled)
  codReceived: DeliveryGroup; // … of which the cash was handed in
  advance: DeliveryGroup; // products paid before delivery
  deliveryPaid: Decimal; // delivery product amount received
  deliveryUnpaid: Decimal; // delivery product amount still to come
  riderCollected: Decimal; // collect amount of delivered orders
  riderPending: Decimal; // collect amount of orders not yet delivered
  byService: Map<Key, DeliveryGroup>;
  byAdvanceMethod: Map<Key, DeliveryGroup>;
  methods: Map<Key, Decimal>; // money received per method
  storeMethods: Map<Key, Decimal>;
  deliveryMethods: Map<Key, Decimal>;
  refundMethods: Map<Key, Decimal>;
};

const empty = (): Figures => ({
  bills: 0,
  billsAmount: Z(),
  voided: 0,
  voidedAmount: Z(),
  returned: 0,
  refundAmount: Z(),
  deliveries: dg(),
  cancelledDeliveries: dg(),
  cod: dg(),
  codReceived: dg(),
  advance: dg(),
  deliveryPaid: Z(),
  deliveryUnpaid: Z(),
  riderCollected: Z(),
  riderPending: Z(),
  byService: new Map(),
  byAdvanceMethod: new Map(),
  methods: new Map(),
  storeMethods: new Map(),
  deliveryMethods: new Map(),
  refundMethods: new Map(),
});
const bump = (m: Map<Key, Decimal>, k: Key, v: Decimal) => m.set(k, (m.get(k) ?? Z()).plus(v));
const bumpDg = (m: Map<Key, DeliveryGroup>, k: Key, v: DeliveryGroup) => {
  if (!m.has(k)) m.set(k, dg());
  addDg(m.get(k)!, v);
};

/** Totals derived from the recorded figures. */
export function derived(f: Figures) {
  const orders = f.bills + f.deliveries.orders;
  const grossSales = f.billsAmount.plus(f.deliveries.amount);
  const revenue = grossSales.minus(f.refundAmount);
  const received = f.billsAmount.minus(f.refundAmount).plus(f.deliveryPaid);
  return { orders, grossSales, revenue, received, outstanding: f.deliveryUnpaid, cancelled: f.voided + f.cancelledDeliveries.orders };
}

export type ProductRow = { key: string; name: string; category: string; unit: string; unitLabel: string | null; qty: Decimal; amount: Decimal; returnedQty: Decimal; returnedAmount: Decimal; netQty: Decimal; netAmount: Decimal; storeQty: Decimal; deliveryQty: Decimal };
export type TrendRow = { bucket: string; branchId: string; bills: number; billsAmount: Decimal; deliveries: number; deliveriesAmount: Decimal; fares: Decimal };

export type Analytics = {
  byBranch: Map<string, Figures>;
  total: Figures;
  products: ProductRow[];
  productsByBranch: Map<string, ProductRow[]>;
  trend: TrendRow[];
};

function merge(into: Figures, f: Figures) {
  into.bills += f.bills;
  into.billsAmount = into.billsAmount.plus(f.billsAmount);
  into.voided += f.voided;
  into.voidedAmount = into.voidedAmount.plus(f.voidedAmount);
  into.returned += f.returned;
  into.refundAmount = into.refundAmount.plus(f.refundAmount);
  for (const k of ["deliveries", "cancelledDeliveries", "cod", "codReceived", "advance"] as const) addDg(into[k], f[k]);
  for (const k of ["deliveryPaid", "deliveryUnpaid", "riderCollected", "riderPending"] as const) into[k] = into[k].plus(f[k]);
  for (const [k, v] of f.byService) bumpDg(into.byService, k, v);
  for (const [k, v] of f.byAdvanceMethod) bumpDg(into.byAdvanceMethod, k, v);
  for (const k of ["methods", "storeMethods", "deliveryMethods", "refundMethods"] as const) for (const [m, v] of f[k]) bump(into[k], m, v);
}

export async function analytics(opts: { branchIds: string[]; from: Date; to: Date; categoryId?: string; trendUnit: "day" | "week" | "month" }): Promise<Analytics> {
  const { branchIds, from, to } = opts;
  const byBranch = new Map<string, Figures>(branchIds.map((b) => [b, empty()]));
  const F = (b: string) => {
    if (!byBranch.has(b)) byBranch.set(b, empty());
    return byBranch.get(b)!;
  };
  const inBranch = (col: Prisma.Sql) => Prisma.sql`${col} = ANY(${branchIds}::text[])`;
  const inRange = (col: Prisma.Sql) => Prisma.sql`${col} >= ${from} AND ${col} < ${to}`;
  const catCond =
    opts.categoryId === "none" ? Prisma.sql`AND p."categoryId" IS NULL` : opts.categoryId ? Prisma.sql`AND p."categoryId" = ${opts.categoryId}` : Prisma.empty;
  const unit = Prisma.raw(`'${opts.trendUnit}'`); // whitelisted by the type

  const [bills, payments, refunds, refundCounts, deliveries, sold, returned, trend] = await Promise.all([
    db.$queryRaw<{ branchId: string; bills: bigint; amount: unknown; voided: bigint; voidedAmount: unknown; change: unknown }[]>`
      SELECT s."branchId",
        count(*) FILTER (WHERE s."status" <> 'VOIDED') AS bills,
        sum(s."grandTotal") FILTER (WHERE s."status" <> 'VOIDED') AS amount,
        count(*) FILTER (WHERE s."status" = 'VOIDED') AS voided,
        sum(s."grandTotal") FILTER (WHERE s."status" = 'VOIDED') AS "voidedAmount",
        sum(s."changeDue") FILTER (WHERE s."status" <> 'VOIDED') AS change
      FROM "Sale" s WHERE ${inBranch(Prisma.sql`s."branchId"`)} AND ${inRange(Prisma.sql`s."createdAt"`)}
      GROUP BY 1`,
    db.$queryRaw<{ branchId: string; method: string; amount: unknown }[]>`
      SELECT s."branchId", p."method"::text AS method, sum(p."amount") AS amount
      FROM "Payment" p JOIN "Sale" s ON s."id" = p."saleId"
      WHERE s."status" <> 'VOIDED' AND ${inBranch(Prisma.sql`s."branchId"`)} AND ${inRange(Prisma.sql`s."createdAt"`)}
      GROUP BY 1, 2`,
    db.$queryRaw<{ branchId: string; method: string; amount: unknown }[]>`
      SELECT s."branchId", r."method"::text AS method, sum(r."amount") AS amount
      FROM "Refund" r JOIN "Sale" s ON s."id" = r."saleId"
      WHERE ${inBranch(Prisma.sql`s."branchId"`)} AND ${inRange(Prisma.sql`r."createdAt"`)}
      GROUP BY 1, 2`,
    db.$queryRaw<{ branchId: string; n: bigint }[]>`
      SELECT s."branchId", count(DISTINCT r."saleId") AS n
      FROM "Refund" r JOIN "Sale" s ON s."id" = r."saleId"
      WHERE ${inBranch(Prisma.sql`s."branchId"`)} AND ${inRange(Prisma.sql`r."createdAt"`)}
      GROUP BY 1`,
    db.$queryRaw<{ branchId: string; service: string; serviceOther: string | null; cod: boolean; status: string; pay: string; method: string; n: bigint; amount: unknown; fare: unknown; collect: unknown }[]>`
      SELECT o."branchId", o."service"::text AS service, o."serviceOther", o."cashOnDelivery" AS cod, o."status"::text AS status,
        o."paymentStatus"::text AS pay, o."paymentMethod"::text AS method,
        count(*) AS n, sum(o."grandTotal") AS amount, sum(o."deliveryFare") AS fare, sum(o."collectAmount") AS collect
      FROM "DeliveryOrder" o WHERE ${inBranch(Prisma.sql`o."branchId"`)} AND ${inRange(Prisma.sql`o."createdAt"`)}
      GROUP BY 1, 2, 3, 4, 5, 6, 7`,
    db.$queryRaw<{ branchId: string; key: string; name: string; unit: string; unitLabel: string | null; category: string | null; qty: unknown; amount: unknown; storeQty: unknown; deliveryQty: unknown }[]>`
      SELECT x."branchId", coalesce(x."productId", x."name") AS key, max(x."name") AS name, x."unit", x."unitLabel", max(c."name") AS category,
        sum(x.qty) AS qty, sum(x.amount) AS amount,
        sum(x.qty) FILTER (WHERE x.src = 's') AS "storeQty", sum(x.qty) FILTER (WHERE x.src = 'd') AS "deliveryQty"
      FROM (
        SELECT s."branchId", i."productId", i."name", i."unit"::text AS unit, i."unitLabel", i."quantity" AS qty,
          i."lineTotal" * s."grandTotal" / NULLIF(s."subtotal", 0) AS amount, 's' AS src
        FROM "SaleItem" i JOIN "Sale" s ON s."id" = i."saleId"
        WHERE s."status" <> 'VOIDED' AND ${inBranch(Prisma.sql`s."branchId"`)} AND ${inRange(Prisma.sql`s."createdAt"`)}
        UNION ALL
        SELECT o."branchId", i."productId", i."name", i."unit"::text, i."unitLabel", i."quantity",
          i."lineTotal" * o."grandTotal" / NULLIF(o."subtotal", 0), 'd'
        FROM "DeliveryOrderItem" i JOIN "DeliveryOrder" o ON o."id" = i."orderId"
        WHERE o."status" <> 'CANCELLED' AND ${inBranch(Prisma.sql`o."branchId"`)} AND ${inRange(Prisma.sql`o."createdAt"`)}
      ) x
      LEFT JOIN "Product" p ON p."id" = x."productId"
      LEFT JOIN "Category" c ON c."id" = p."categoryId"
      WHERE true ${catCond}
      GROUP BY x."branchId", 2, x."unit", x."unitLabel"`,
    db.$queryRaw<{ branchId: string; key: string; name: string; unit: string; unitLabel: string | null; category: string | null; qty: unknown; amount: unknown }[]>`
      SELECT m."branchId", m."productId" AS key, max(it."name") AS name, max(it.unit) AS unit, max(it."unitLabel") AS "unitLabel", max(c."name") AS category, sum(m."quantity") AS qty,
        sum(m."quantity" * it.rate * s."grandTotal" / NULLIF(s."subtotal", 0)) AS amount
      FROM "StockMovement" m
      JOIN "Sale" s ON s."id" = m."returnOfSaleId"
      LEFT JOIN "Product" p ON p."id" = m."productId"
      LEFT JOIN "Category" c ON c."id" = p."categoryId"
      JOIN LATERAL (
        SELECT i."lineTotal" / NULLIF(i."quantity", 0) AS rate, i."name", i."unit"::text AS unit, i."unitLabel" FROM "SaleItem" i
        WHERE i."saleId" = s."id" AND i."productId" = m."productId" AND coalesce(i."variantId", '') = m."variantKey" LIMIT 1
      ) it ON true
      WHERE m."type" = 'RETURN' AND ${inBranch(Prisma.sql`m."branchId"`)} AND ${inRange(Prisma.sql`m."createdAt"`)} ${catCond}
      GROUP BY 1, 2`,
    db.$queryRaw<{ bucket: Date; branchId: string; bills: bigint; billsAmount: unknown; deliveries: bigint; deliveriesAmount: unknown; fares: unknown }[]>`
      SELECT date_trunc(${unit}, x.t + interval '5 hours') AS bucket, x."branchId",
        count(*) FILTER (WHERE x.src = 's') AS bills, sum(x.amount) FILTER (WHERE x.src = 's') AS "billsAmount",
        count(*) FILTER (WHERE x.src = 'd') AS deliveries, sum(x.amount) FILTER (WHERE x.src = 'd') AS "deliveriesAmount",
        sum(x.fare) AS fares
      FROM (
        SELECT s."createdAt" AS t, s."branchId", s."grandTotal" AS amount, 0::numeric AS fare, 's' AS src FROM "Sale" s
        WHERE s."status" <> 'VOIDED' AND ${inBranch(Prisma.sql`s."branchId"`)} AND ${inRange(Prisma.sql`s."createdAt"`)}
        UNION ALL
        SELECT o."createdAt", o."branchId", o."grandTotal", o."deliveryFare", 'd' FROM "DeliveryOrder" o
        WHERE o."status" <> 'CANCELLED' AND ${inBranch(Prisma.sql`o."branchId"`)} AND ${inRange(Prisma.sql`o."createdAt"`)}
      ) x
      GROUP BY 1, 2 ORDER BY 1`,
  ]);

  const change = new Map<string, Decimal>();
  for (const r of bills) {
    const f = F(r.branchId);
    f.bills = int(r.bills);
    f.billsAmount = num(r.amount);
    f.voided = int(r.voided);
    f.voidedAmount = num(r.voidedAmount);
    change.set(r.branchId, num(r.change));
  }
  for (const r of payments) {
    const amount = r.method === "CASH" ? num(r.amount).minus(change.get(r.branchId) ?? 0) : num(r.amount);
    bump(F(r.branchId).storeMethods, r.method, amount);
  }
  for (const r of refunds) {
    const f = F(r.branchId);
    f.refundAmount = f.refundAmount.plus(num(r.amount));
    bump(f.refundMethods, r.method, num(r.amount));
  }
  for (const r of refundCounts) F(r.branchId).returned = int(r.n);
  for (const r of deliveries) {
    const f = F(r.branchId);
    const g: DeliveryGroup = { orders: int(r.n), amount: num(r.amount), fare: num(r.fare), collect: num(r.collect) };
    if (r.status === "CANCELLED") {
      addDg(f.cancelledDeliveries, g);
      continue;
    }
    addDg(f.deliveries, g);
    bumpDg(f.byService, serviceName(r.service, r.serviceOther), g);
    if (r.cod) {
      addDg(f.cod, g);
      if (r.pay === "PAID") addDg(f.codReceived, g);
    } else if (r.pay === "PAID") {
      addDg(f.advance, g);
      bumpDg(f.byAdvanceMethod, r.method, g);
    }
    if (r.pay === "PAID") {
      f.deliveryPaid = f.deliveryPaid.plus(g.amount);
      bump(f.deliveryMethods, r.method, g.amount);
    } else f.deliveryUnpaid = f.deliveryUnpaid.plus(g.amount);
    if (r.status === "DELIVERED") f.riderCollected = f.riderCollected.plus(g.collect);
    else f.riderPending = f.riderPending.plus(g.collect);
  }
  for (const f of byBranch.values()) {
    for (const [m, v] of f.storeMethods) bump(f.methods, m, v);
    for (const [m, v] of f.refundMethods) bump(f.methods, m, v.negated());
    for (const [m, v] of f.deliveryMethods) bump(f.methods, m, v);
  }
  const total = empty();
  for (const f of byBranch.values()) merge(total, f);

  // Products: sold (bills + deliveries) minus customer returns.
  const ret = new Map<string, { qty: Decimal; amount: Decimal }>();
  for (const r of returned) ret.set(`${r.branchId}|${r.key}`, { qty: num(r.qty), amount: num(r.amount) });
  // Returns of items sold before the period: shown with nothing sold in the period.
  const sold2 = [...sold];
  for (const r of returned) if (!sold.some((x) => x.branchId === r.branchId && x.key === r.key)) sold2.push({ branchId: r.branchId, key: r.key, name: r.name, unit: r.unit, unitLabel: r.unitLabel, category: r.category, qty: 0, amount: 0, storeQty: 0, deliveryQty: 0 });
  const productsByBranch = new Map<string, ProductRow[]>();
  const combined = new Map<string, ProductRow>();
  for (const r of sold2) {
    const back = ret.get(`${r.branchId}|${r.key}`) ?? { qty: Z(), amount: Z() };
    ret.delete(`${r.branchId}|${r.key}`);
    const row: ProductRow = {
      key: r.key,
      name: r.name,
      category: r.category ?? "Uncategorised",
      unit: r.unit,
      unitLabel: r.unitLabel,
      qty: num(r.qty),
      amount: num(r.amount).toDecimalPlaces(2),
      returnedQty: back.qty,
      returnedAmount: back.amount.toDecimalPlaces(2),
      netQty: num(r.qty).minus(back.qty),
      netAmount: num(r.amount).minus(back.amount).toDecimalPlaces(2),
      storeQty: num(r.storeQty),
      deliveryQty: num(r.deliveryQty),
    };
    if (!productsByBranch.has(r.branchId)) productsByBranch.set(r.branchId, []);
    productsByBranch.get(r.branchId)!.push(row);
    const k = `${r.key}|${r.unit}|${r.unitLabel ?? ""}`;
    const c = combined.get(k);
    if (!c) combined.set(k, { ...row });
    else
      for (const f of ["qty", "amount", "returnedQty", "returnedAmount", "netQty", "netAmount", "storeQty", "deliveryQty"] as const) c[f] = c[f].plus(row[f]);
  }
  const sortRows = (rows: ProductRow[]) => rows.sort((a, b) => b.netAmount.comparedTo(a.netAmount) || a.name.localeCompare(b.name));
  for (const rows of productsByBranch.values()) sortRows(rows);

  return {
    byBranch,
    total,
    products: sortRows([...combined.values()]),
    productsByBranch,
    trend: trend.map((t) => ({
      bucket: t.bucket instanceof Date ? t.bucket.toISOString().slice(0, 10) : String(t.bucket).slice(0, 10),
      branchId: t.branchId,
      bills: int(t.bills),
      billsAmount: num(t.billsAmount),
      deliveries: int(t.deliveries),
      deliveriesAmount: num(t.deliveriesAmount),
      fares: num(t.fares),
    })),
  };
}

/** Delivery orders of the period (newest first) for the delivery history table. */
export function deliveryHistory(opts: { branchIds: string[]; from: Date; to: Date; take?: number }) {
  return db.deliveryOrder.findMany({
    where: { branchId: { in: opts.branchIds }, createdAt: { gte: opts.from, lt: opts.to } },
    orderBy: { createdAt: "desc" },
    take: opts.take ?? 300,
    include: { branch: { select: { code: true } } },
  });
}
