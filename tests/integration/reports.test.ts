import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { checkout } from "@/features/billing/checkout";
import { createDeliveryOrder, updateDeliveryOrder } from "@/features/delivery/service";
import { returnItems, voidSale } from "@/features/inventory/service";
import { analytics, derived } from "@/features/reports/analytics";
import { reportRange } from "@/features/reports/period";
import type { Actor } from "@/lib/permissions";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const ids: Record<string, string> = {};
let manager: Actor, cashier: Actor, fsdCashier: Actor;

beforeAll(async () => {
  await db.$executeRawUnsafe(`TRUNCATE "StockMovement","StockTransfer","BranchStock","DeliveryOrder","DeliveryOrderItem","Refund","Sale","SaleItem","Payment","AuditLog","BranchPrice","ProductBarcode","ProductVariant","Product","Category","UserBranch","User","Branch","Setting" CASCADE`);
  ids.lhr = (await db.branch.create({ data: { code: "LHR", name: "Lahore", city: "Lahore" } })).id;
  ids.fsd = (await db.branch.create({ data: { code: "FSD", name: "Faisalabad", city: "Faisalabad" } })).id;
  const mk = async (username: string, role: "CASHIER" | "BRANCH_MANAGER", branch: string) => (await db.user.create({ data: { username, name: username, role, passwordHash: "x", branches: { create: [{ branchId: branch }] } } })).id;
  manager = { id: await mk("sana", "BRANCH_MANAGER", ids.lhr), role: "BRANCH_MANAGER", branchIds: [ids.lhr] };
  cashier = { id: await mk("ali", "CASHIER", ids.lhr), role: "CASHIER", branchIds: [ids.lhr] };
  fsdCashier = { id: await mk("bilal", "CASHIER", ids.fsd), role: "CASHIER", branchIds: [ids.fsd] };
  ids.cat = (await db.category.create({ data: { name: "Fresh Fish" } })).id;
  ids.fish = (await db.product.create({ data: { code: "RAHU", name: "Rahu Fish", unit: "KG", price: "1000", allowDecimal: true, categoryId: ids.cat } })).id;
  ids.nug = (await db.product.create({ data: { code: "NUG", name: "Nuggets", unit: "PACKET", price: "500" } })).id;
});
afterAll(() => db.$disconnect());

const line = (productId: string, quantity: string) => ({ productId, variantId: null, quantity, openPrice: null });
const customer = (c: Record<string, unknown>) => ({ customerName: "Ayesha", customerPhone: "0300 1234567", address: "House 1, Lahore", service: "BYKEA", ...c });

describe("analytics & reports", () => {
  it("adds up bills, payments by method, cancellations, returns, deliveries (COD vs advance) and products", async () => {
    // LHR in-store: 2 kg fish = 2000 paid EasyPaisa 2000; 3 nuggets = 1500 paid cash 2000 (change 500)
    const s1 = await checkout(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [line(ids.fish, "2")], discount: null, payments: [{ method: "EASYPAISA", amount: "2000" }] });
    const s2 = await checkout(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [line(ids.nug, "3")], discount: null, payments: [{ method: "CASH", amount: "2000" }] });
    // a bill that gets cancelled (1 nugget 500) and one with a return (1 of 2 nuggets → refund 500 cash)
    const s3 = await checkout(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [line(ids.nug, "1")], discount: null, payments: [{ method: "CASH", amount: "500" }] });
    const s4 = await checkout(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [line(ids.nug, "2")], discount: null, payments: [{ method: "JAZZCASH", amount: "1000" }] });
    if (!s1.ok || !s2.ok || !s3.ok || !s4.ok) throw new Error("checkout failed");
    expect((await voidSale(manager, s3.sale.id, "Wrong bill")).ok).toBe(true);
    const item = await db.saleItem.findFirstOrThrow({ where: { saleId: s4.sale.id } });
    expect((await returnItems(manager, { saleId: s4.sale.id, reason: "Not fresh", method: "JAZZCASH", lines: [{ saleItemId: item.id, quantity: "1" }] })).ok).toBe(true);

    // Deliveries: COD 2500 + fare 200 (delivered, cash received); bank transfer 2500 + fare 200; JazzCash 1000 + fare 150 (cancelled)
    const cod = await createDeliveryOrder(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [line(ids.fish, "2.5")], discount: null, customer: customer({ paymentMethod: "CASH", paymentStatus: "COLLECT", deliveryFare: "200", service: "INDRIVE" }) });
    const adv = await createDeliveryOrder(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [line(ids.nug, "5")], discount: null, customer: customer({ paymentMethod: "BANK_TRANSFER", paymentStatus: "PAID", deliveryFare: "200" }) });
    const can = await createDeliveryOrder(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [line(ids.fish, "1")], discount: null, customer: customer({ paymentMethod: "JAZZCASH", paymentStatus: "PAID", deliveryFare: "150", service: "YANGO" }) });
    if (!cod.ok || !adv.ok || !can.ok) throw new Error("delivery failed");
    expect((await updateDeliveryOrder(cashier, cod.order.id, { status: "DELIVERED", paymentStatus: "PAID" })).ok).toBe(true);
    expect((await updateDeliveryOrder(manager, can.order.id, { status: "CANCELLED" })).ok).toBe(true);

    // FSD: one cash bill 1000
    const f1 = await checkout(fsdCashier, ids.fsd, { idempotencyKey: randomUUID(), lines: [line(ids.fish, "1")], discount: null, payments: [{ method: "CASH", amount: "1000" }] });
    expect(f1.ok).toBe(true);

    const r = reportRange({ period: "daily" });
    const a = await analytics({ branchIds: [ids.lhr, ids.fsd], from: r.from, to: r.to, trendUnit: "day" });
    const lhr = a.byBranch.get(ids.lhr)!;
    const x = derived(lhr);
    expect([lhr.bills, lhr.billsAmount.toFixed(2), lhr.voided, lhr.voidedAmount.toFixed(2), lhr.returned, lhr.refundAmount.toFixed(2)]).toEqual([3, "4500.00", 1, "500.00", 1, "500.00"]);
    expect([lhr.deliveries.orders, lhr.deliveries.amount.toFixed(2), lhr.deliveries.fare.toFixed(2), lhr.cancelledDeliveries.orders]).toEqual([2, "5000.00", "400.00", 1]);
    expect([lhr.cod.orders, lhr.cod.collect.toFixed(2), lhr.advance.orders, lhr.advance.collect.toFixed(2)]).toEqual([1, "2700.00", 1, "200.00"]);
    expect([lhr.riderCollected.toFixed(2), lhr.riderPending.toFixed(2)]).toEqual(["2700.00", "200.00"]);
    // orders 3 bills + 2 deliveries; revenue = 4500 + 5000 − 500 refund; all paid (COD cash received)
    expect([x.orders, x.grossSales.toFixed(2), x.revenue.toFixed(2), x.received.toFixed(2), x.outstanding.toFixed(2), x.cancelled]).toEqual([5, "9500.00", "9000.00", "9000.00", "0.00", 2]);
    // methods: cash 2000−500 change + COD 2500 = 4000; EasyPaisa 2000; JazzCash 1000 − 500 refund = 500; bank 2500 (fares excluded)
    const m = Object.fromEntries([...lhr.methods].map(([k, v]) => [k, v.toFixed(2)]));
    expect(m).toEqual({ CASH: "4000.00", EASYPAISA: "2000.00", JAZZCASH: "500.00", BANK_TRANSFER: "2500.00" });
    expect([...lhr.methods.values()].reduce((s, v) => s.plus(v), lhr.refundAmount.minus(lhr.refundAmount)).toFixed(2)).toBe(x.received.toFixed(2));
    expect(Object.fromEntries([...lhr.byService].map(([k, v]) => [k, v.orders]))).toEqual({ inDrive: 1, Bykea: 1 });

    // products for LHR: fish 2 + 2.5 = 4.5 kg = 4500; nuggets 3 + 2 + 5 = 10, 1 returned → 9 net, 4500 net
    const p = Object.fromEntries(a.productsByBranch.get(ids.lhr)!.map((r) => [r.name, [r.qty.toString(), r.returnedQty.toString(), r.netQty.toString(), r.netAmount.toFixed(2), r.category]]));
    expect(p).toEqual({ "Rahu Fish": ["4.5", "0", "4.5", "4500.00", "Fresh Fish"], Nuggets: ["10", "1", "9", "4500.00", "Uncategorised"] });
    // product totals match revenue (no bill discounts here)
    expect(a.productsByBranch.get(ids.lhr)!.reduce((s, r) => s.plus(r.netAmount), lhr.refundAmount.minus(lhr.refundAmount)).toFixed(2)).toBe(x.revenue.toFixed(2));

    // combined = both branches; FSD separate
    expect(derived(a.total).revenue.toFixed(2)).toBe("10000.00");
    expect(derived(a.byBranch.get(ids.fsd)!).orders).toBe(1);
    // category filter: only Fresh Fish in the product list
    const only = await analytics({ branchIds: [ids.lhr, ids.fsd], from: r.from, to: r.to, categoryId: ids.cat, trendUnit: "day" });
    expect(only.products.map((x) => [x.name, x.netQty.toString()])).toEqual([["Rahu Fish", "5.5"]]);
    // trend: one day bucket per branch
    expect(a.trend.filter((t) => t.branchId === ids.lhr).map((t) => [t.bills, t.deliveries, t.billsAmount.toFixed(2), t.fares.toFixed(2)])).toEqual([[3, 2, "4500.00", "400.00"]]);

    // branch scope: an FSD-only report has none of LHR's numbers; another day has nothing
    const fsdOnly = await analytics({ branchIds: [ids.fsd], from: r.from, to: r.to, trendUnit: "day" });
    expect([...fsdOnly.byBranch.keys()]).toEqual([ids.fsd]);
    const yesterday = reportRange({ period: "date", date: new Date(r.from.getTime() - 3600_000 * 12).toISOString().slice(0, 10) });
    const none = await analytics({ branchIds: [ids.lhr], from: yesterday.from, to: yesterday.to, trendUnit: "day" });
    expect(derived(none.total).orders).toBe(0);
  });

  it("unpaid cash-on-delivery is outstanding until the cash is handed in", async () => {
    const o = await createDeliveryOrder(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [line(ids.nug, "2")], discount: null, customer: customer({ paymentMethod: "CASH", paymentStatus: "COLLECT", deliveryFare: "100" }) });
    if (!o.ok) throw new Error(o.error);
    const r = reportRange({ period: "daily" });
    const lhr = (await analytics({ branchIds: [ids.lhr], from: r.from, to: r.to, trendUnit: "day" })).byBranch.get(ids.lhr)!;
    expect([derived(lhr).outstanding.toFixed(2), lhr.cod.orders, lhr.codReceived.orders, lhr.riderPending.toFixed(2)]).toEqual(["1000.00", 2, 1, "1300.00"]);
  });
});

describe("report periods (Pakistan time)", () => {
  const now = new Date("2026-12-05T20:30:00Z"); // 6 Dec 01:30 in Karachi
  it("daily, date-wise, weekly, monthly and custom ranges", () => {
    expect(reportRange({ period: "daily" }, now)).toMatchObject({ from: new Date("2026-12-05T19:00:00Z"), to: new Date("2026-12-06T19:00:00Z"), days: 1 });
    expect(reportRange({ period: "date", date: "2026-11-30" }, now)).toMatchObject({ from: new Date("2026-11-29T19:00:00Z"), days: 1, label: "30 Nov 2026" });
    expect(reportRange({ period: "weekly", date: "2026-12-06" }, now)).toMatchObject({ from: new Date("2026-11-29T19:00:00Z"), to: new Date("2026-12-06T19:00:00Z"), days: 7 });
    expect(reportRange({ period: "monthly", month: "2026-02" }, now)).toMatchObject({ from: new Date("2026-01-31T19:00:00Z"), to: new Date("2026-02-28T19:00:00Z"), days: 28, label: "February 2026" });
    expect(reportRange({ period: "custom", from: "2026-12-03", to: "2026-12-01" }, now)).toMatchObject({ fromDay: "2026-12-01", toDay: "2026-12-03", days: 3 });
    expect(reportRange({ period: "nonsense" }, now).period).toBe("daily");
  });
});
