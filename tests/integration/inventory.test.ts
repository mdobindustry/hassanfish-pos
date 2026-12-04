import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { checkout } from "@/features/billing/checkout";
import { syncOfflineSale } from "@/features/billing/offline-sync";
import { createDeliveryOrder, updateDeliveryOrder } from "@/features/delivery/service";
import { adjustStock, assignStock, returnItems, setReorderLevel, voidSale } from "@/features/inventory/service";
import { stockReport } from "@/features/inventory/report";
import type { Actor } from "@/lib/permissions";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const ids: Record<string, string> = {};
let admin: Actor, manager: Actor, cashier: Actor, other: Actor;

beforeAll(async () => {
  await db.$executeRawUnsafe(`TRUNCATE "StockMovement","StockTransfer","BranchStock","DeliveryOrder","DeliveryOrderItem","Refund","Sale","SaleItem","Payment","AuditLog","BranchPrice","ProductBarcode","ProductVariant","Product","Category","UserBranch","User","Branch","Setting" CASCADE`);
  ids.lhr = (await db.branch.create({ data: { code: "LHR", name: "Lahore", city: "Lahore" } })).id;
  ids.fsd = (await db.branch.create({ data: { code: "FSD", name: "Faisalabad", city: "Faisalabad" } })).id;
  const mk = async (username: string, role: "SUPER_ADMIN" | "CASHIER" | "BRANCH_MANAGER", branch?: string) =>
    (await db.user.create({ data: { username, name: username, role, passwordHash: "x", ...(branch && { branches: { create: [{ branchId: branch }] } }) } })).id;
  admin = { id: await mk("owner", "SUPER_ADMIN"), role: "SUPER_ADMIN", branchIds: [] };
  manager = { id: await mk("sana", "BRANCH_MANAGER", ids.lhr), role: "BRANCH_MANAGER", branchIds: [ids.lhr] };
  cashier = { id: await mk("ali", "CASHIER", ids.lhr), role: "CASHIER", branchIds: [ids.lhr] };
  other = { id: await mk("bilal", "BRANCH_MANAGER", ids.fsd), role: "BRANCH_MANAGER", branchIds: [ids.fsd] };
  const cat = (await db.category.create({ data: { name: "Fresh Fish" } })).id;
  ids.fish = (await db.product.create({ data: { code: "RAHU", name: "Rahu Fish", unit: "KG", price: "800", allowDecimal: true, categoryId: cat } })).id;
  ids.nug = (await db.product.create({ data: { code: "NUG", name: "Nuggets", unit: "PACKET", price: "450" } })).id;
});
afterAll(() => db.$disconnect());

const stock = async (branchId: string, productId: string) => (await db.branchStock.findUnique({ where: { branchId_productId_variantKey: { branchId, productId, variantKey: "" } } }))?.quantity.toString();
const pay = (amount: string) => [{ method: "CASH" as const, amount }];

describe("branch inventory", () => {
  it("admin assigns stock in different units; numbered transfer; retry never doubles it; others may not", async () => {
    const key = randomUUID();
    const input = { idempotencyKey: key, branchId: ids.lhr, note: "Opening stock", lines: [{ productId: ids.nug, variantId: null, quantity: "100" }, { productId: ids.fish, variantId: null, quantity: "50000", entryUnit: "G" }] };
    const [a, b] = await Promise.all([assignStock(admin, input), assignStock(admin, input)]);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok) expect(a.transfer.transferNo).toBe("LHR-T00001");
    expect(await stock(ids.lhr, ids.nug)).toBe("100");
    expect(await stock(ids.lhr, ids.fish)).toBe("50");
    expect((await assignStock(manager, { ...input, idempotencyKey: randomUUID() })).ok).toBe(false);
    expect((await assignStock(admin, { ...input, idempotencyKey: randomUUID(), lines: [{ productId: ids.nug, variantId: null, quantity: "1.5" }] })).ok).toBe(false); // packets are whole
    // A second branch gets its own stock
    expect((await assignStock(admin, { idempotencyKey: randomUUID(), branchId: ids.fsd, lines: [{ productId: ids.nug, variantId: null, quantity: "30" }] })).ok).toBe(true);
    expect(await stock(ids.fsd, ids.nug)).toBe("30");
  });

  it("a sale deducts once (retries and concurrent taps included); viewing/reprinting changes nothing", async () => {
    const bill = { idempotencyKey: randomUUID(), lines: [{ productId: ids.nug, variantId: null, quantity: "5", openPrice: null }, { productId: ids.fish, variantId: null, quantity: "1.25", openPrice: null }], discount: null, payments: pay("5000") };
    const rs = await Promise.all([checkout(cashier, ids.lhr, bill), checkout(cashier, ids.lhr, bill), checkout(cashier, ids.lhr, bill)]);
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(await stock(ids.lhr, ids.nug)).toBe("95");
    expect(await stock(ids.lhr, ids.fish)).toBe("48.75");
    expect(await stock(ids.fsd, ids.nug)).toBe("30"); // other branch untouched
    expect(await db.stockMovement.count({ where: { type: "SALE" } })).toBe(2);
  });

  it("an offline sale deducts when it syncs, once, dated at the time of sale", async () => {
    const soldAt = new Date(Date.now() - 3600_000);
    const s = { id: randomUUID(), branchId: ids.lhr, soldAt: soldAt.toISOString(), lines: [{ productId: ids.nug, variantId: null, quantity: "2.000", unitPrice: "450" }], discount: null, taxPercent: 0, rounding: "NEAREST_1", payments: pay("900"), grandTotal: "900.00" };
    const settings = await db.setting.findMany();
    if (!settings.length) expect(true).toBe(true);
    const r1 = await syncOfflineSale(cashier, s);
    const r2 = await syncOfflineSale(cashier, s);
    expect(r1.ok && r2.ok).toBe(true);
    expect(await stock(ids.lhr, ids.nug)).toBe("93");
    const m = await db.stockMovement.findFirstOrThrow({ where: { type: "SALE", quantity: "-2" } });
    expect(Math.abs(m.createdAt.getTime() - soldAt.getTime())).toBeLessThan(1000);
  });

  it("cancelling an invoice returns its stock exactly once; only managers/admin, own branch", async () => {
    const r = await checkout(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [{ productId: ids.nug, variantId: null, quantity: "3", openPrice: null }], discount: null, payments: pay("1350") });
    if (!r.ok) throw new Error(r.error);
    expect(await stock(ids.lhr, ids.nug)).toBe("90");
    expect((await voidSale(cashier, r.sale.id, "wrong bill")).ok).toBe(false);
    expect((await voidSale(other, r.sale.id, "wrong bill")).ok).toBe(false);
    const [a, b] = await Promise.all([voidSale(manager, r.sale.id, "Wrong bill"), voidSale(manager, r.sale.id, "Wrong bill")]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(await stock(ids.lhr, ids.nug)).toBe("93");
    expect((await db.sale.findUniqueOrThrow({ where: { id: r.sale.id } })).status).toBe("VOIDED");
  });

  it("returns: stock back, proportional refund, never more than sold", async () => {
    const r = await checkout(manager, ids.lhr, { idempotencyKey: randomUUID(), lines: [{ productId: ids.nug, variantId: null, quantity: "4", openPrice: null }], discount: { type: "PERCENT", value: "10" }, payments: pay("1620") });
    if (!r.ok) throw new Error(r.error);
    expect(await stock(ids.lhr, ids.nug)).toBe("89");
    const item = await db.saleItem.findFirstOrThrow({ where: { saleId: r.sale.id } });
    expect((await returnItems(cashier, { saleId: r.sale.id, reason: "Spoiled", lines: [{ saleItemId: item.id, quantity: "1" }] })).ok).toBe(false);
    const one = await returnItems(manager, { saleId: r.sale.id, reason: "Spoiled", lines: [{ saleItemId: item.id, quantity: "1" }] });
    expect(one.ok && one.refund).toBe("405.00"); // 1 of 4 packets of a 1,620 bill
    expect(await stock(ids.lhr, ids.nug)).toBe("90");
    expect((await returnItems(manager, { saleId: r.sale.id, reason: "x again", lines: [{ saleItemId: item.id, quantity: "4" }] })).ok).toBe(false);
    const rest = await returnItems(manager, { saleId: r.sale.id, reason: "Rest back", lines: [{ saleItemId: item.id, quantity: "3" }] });
    expect(rest.ok && rest.refund).toBe("1215.00");
    const s = await db.sale.findUniqueOrThrow({ where: { id: r.sale.id } });
    expect(s.status).toBe("REFUNDED");
    expect(s.refundedTotal.toFixed(2)).toBe("1620.00");
    expect(await stock(ids.lhr, ids.nug)).toBe("93");
    expect((await voidSale(manager, r.sale.id, "after return")).ok).toBe(false);
  });

  it("delivery orders deduct; cancelling restores once", async () => {
    const o = await createDeliveryOrder(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [{ productId: ids.fish, variantId: null, quantity: "2", openPrice: null }], discount: null, customer: { customerName: "Ayesha", customerPhone: "0300 1234567", address: "House 1, Lahore", service: "BYKEA", paymentMethod: "CASH", paymentStatus: "COLLECT" } });
    if (!o.ok) throw new Error(o.error);
    expect(await stock(ids.lhr, ids.fish)).toBe("46.75");
    const [a, b] = await Promise.all([updateDeliveryOrder(cashier, o.order.id, { status: "CANCELLED" }), updateDeliveryOrder(cashier, o.order.id, { status: "CANCELLED" })]);
    expect([a.ok, b.ok].filter(Boolean).length).toBeGreaterThanOrEqual(1);
    expect(await stock(ids.lhr, ids.fish)).toBe("48.75");
    expect(await db.stockMovement.count({ where: { type: "DELIVERY_CANCEL" } })).toBe(1);
  });

  it("admin corrections need a reason and are recorded; managers cannot", async () => {
    expect((await adjustStock(manager, { branchId: ids.lhr, productId: ids.fish, variantId: null, direction: "REMOVE", quantity: "750", entryUnit: "G", reason: "Damaged" })).ok).toBe(false);
    expect((await adjustStock(admin, { branchId: ids.lhr, productId: ids.fish, variantId: null, direction: "REMOVE", quantity: "750", entryUnit: "G", reason: "" })).ok).toBe(false);
    const r = await adjustStock(admin, { branchId: ids.lhr, productId: ids.fish, variantId: null, direction: "REMOVE", quantity: "750", entryUnit: "G", reason: "Damaged in ice box" });
    expect(r.ok && r.balance).toBe("48.000");
    const m = await db.stockMovement.findFirstOrThrow({ where: { type: "ADJUSTMENT" } });
    expect(m).toMatchObject({ reason: "Damaged in ice box", createdById: admin.id });
    expect((await setReorderLevel(manager, { branchId: ids.lhr, productId: ids.nug, variantId: null, level: "95" })).ok).toBe(false);
    expect((await setReorderLevel(admin, { branchId: ids.lhr, productId: ids.nug, variantId: null, level: "95" })).ok).toBe(true);
  });

  it("report adds up: received − sold + returned ± corrections = remaining, per branch", async () => {
    await assignStock(admin, { idempotencyKey: randomUUID(), branchId: ids.lhr, lines: [{ productId: ids.nug, variantId: null, quantity: "50" }] });
    const rows = await stockReport({ branchIds: [ids.lhr] });
    const nug = rows.find((r) => r.productId === ids.nug)!;
    expect(nug.initial.toString()).toBe("100");
    expect(nug.additional.toString()).toBe("50");
    expect(nug.received.toString()).toBe("150");
    expect(nug.sold.toString()).toBe("11"); // 5 + 2 + 4 (the cancelled 3 not counted)
    expect(nug.returned.toString()).toBe("4");
    expect(nug.current.toString()).toBe("143");
    expect(nug.closing.toString()).toBe("143");
    expect(nug.status).toBe("OK");
    const fish = rows.find((r) => r.productId === ids.fish)!;
    expect(fish.sold.toString()).toBe("1.25");
    expect(fish.adjusted.toString()).toBe("-0.75");
    expect(fish.current.toString()).toBe("48");
    expect(fish.category).toBe("Fresh Fish");
    const fsd = await stockReport({ branchIds: [ids.fsd] });
    expect(fsd.map((r) => r.productId)).toEqual([ids.nug]);
    // A period that starts after everything: opening = closing = current, nothing moved.
    const later = await stockReport({ branchIds: [ids.lhr], from: new Date(Date.now() + 60_000) });
    const n2 = later.find((r) => r.productId === ids.nug)!;
    expect(n2.opening.toString()).toBe("143");
    expect(n2.sold.toString()).toBe("0");
  });

  it("selling more than the branch holds is allowed but shows as short", async () => {
    const r = await checkout(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [{ productId: ids.fish, variantId: null, quantity: "50", openPrice: null }], discount: null, payments: pay("40000") });
    expect(r.ok).toBe(true);
    const fish = (await stockReport({ branchIds: [ids.lhr] })).find((x) => x.productId === ids.fish)!;
    expect(fish.current.toString()).toBe("-2");
    expect(fish.status).toBe("SHORT");
  });
});
