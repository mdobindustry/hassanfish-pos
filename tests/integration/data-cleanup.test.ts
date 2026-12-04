import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { checkout } from "@/features/billing/checkout";
import { createDeliveryOrder } from "@/features/delivery/service";
import { assignStock, returnItems } from "@/features/inventory/service";
import { editSale } from "@/features/invoices/edit";
import { previewCleanup, runCleanup } from "@/features/data/cleanup";
import { buildBackup } from "@/features/data/backup";
import { hashPassword } from "@/lib/auth/password";
import type { Actor } from "@/lib/permissions";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const ids: Record<string, string> = {};
let admin: Actor, manager: Actor, cashier: Actor;
const sales: string[] = [];

beforeAll(async () => {
  await db.$executeRawUnsafe(`TRUNCATE "InvoiceEdit","StockMovement","StockTransfer","BranchStock","DeliveryOrder","DeliveryOrderItem","Refund","Sale","SaleItem","Payment","AuditLog","BranchPrice","ProductBarcode","ProductVariant","Product","Category","UserBranch","User","Branch","Setting" CASCADE`);
  ids.lhr = (await db.branch.create({ data: { code: "LHR", name: "Lahore", city: "Lahore" } })).id;
  const hash = await hashPassword("Owner#Pass123");
  const mk = async (username: string, role: "SUPER_ADMIN" | "CASHIER" | "BRANCH_MANAGER", branch?: string) =>
    (await db.user.create({ data: { username, name: username, role, passwordHash: hash, ...(branch && { branches: { create: [{ branchId: branch }] } }) } })).id;
  admin = { id: await mk("owner", "SUPER_ADMIN"), role: "SUPER_ADMIN", branchIds: [] };
  manager = { id: await mk("sana", "BRANCH_MANAGER", ids.lhr), role: "BRANCH_MANAGER", branchIds: [ids.lhr] };
  cashier = { id: await mk("ali", "CASHIER", ids.lhr), role: "CASHIER", branchIds: [ids.lhr] };
  ids.nug = (await db.product.create({ data: { code: "NUG", name: "Nuggets", unit: "PACKET", price: "450" } })).id;
  await assignStock(admin, { idempotencyKey: randomUUID(), branchId: ids.lhr, lines: [{ productId: ids.nug, variantId: null, quantity: "100" }] });
  for (let i = 0; i < 4; i++) {
    const r = await checkout(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [{ productId: ids.nug, variantId: null, quantity: "1", openPrice: null }], discount: null, payments: [{ method: "CASH", amount: "450" }] });
    if (!r.ok) throw new Error(r.error);
    sales.push(r.sale.id);
  }
  // Make the first two "old" (March 2026, PKT).
  await db.sale.updateMany({ where: { id: { in: sales.slice(0, 2) } }, data: { createdAt: new Date("2026-03-10T10:00:00+05:00") } });
  const item = await db.saleItem.findFirstOrThrow({ where: { saleId: sales[0] } });
  await returnItems(manager, { saleId: sales[0], reason: "Bad packet", lines: [{ saleItemId: item.id, quantity: "1" }] });
  const item1 = await db.saleItem.findFirstOrThrow({ where: { saleId: sales[1] } });
  await editSale(admin, sales[1], { version: 0, reason: "qty fix", discount: "0", lines: [{ itemId: item1.id, productId: null, variantId: null, quantity: "2", openPrice: null }], payments: [{ method: "CASH", amount: "900" }] });
  const d = await createDeliveryOrder(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [{ productId: ids.nug, variantId: null, quantity: "1", openPrice: null }], discount: null, customer: { customerName: "Ayesha", customerPhone: "0300 1234567", address: "House 12, Street 4, Lahore", service: "BYKEA", paymentMethod: "CASH", paymentStatus: "COLLECT", deliveryFare: "0" } });
  if (!d.ok) throw new Error(d.error);
  ids.order = d.order.id;
});
afterAll(() => db.$disconnect());

const stockNow = async () => (await db.branchStock.findFirstOrThrow({ where: { productId: ids.nug } })).quantity.toString();
const ok = (n: { sales: number; deliveries: number }) => ({ text: "DELETE", password: "Owner#Pass123", backupTaken: true, expectSales: n.sales, expectDeliveries: n.deliveries });

describe("data clean-up", () => {
  it("only the Super Admin; preview changes nothing", async () => {
    expect((await previewCleanup(manager, { mode: "all" })).ok).toBe(false);
    expect((await runCleanup(manager, { mode: "all" }, ok({ sales: 4, deliveries: 1 }))).ok).toBe(false);
    const p = await previewCleanup(admin, { mode: "range", from: "2026-03-01", to: "2026-03-31", branchId: null });
    expect(p.ok && p.preview).toMatchObject({ sales: 2, deliveries: 0, refunds: 1, edits: 1 });
    expect(p.ok && p.preview.saleNos).toEqual(["LHR-000001", "LHR-000002"]);
    expect(await db.sale.count()).toBe(4);
  });

  it("refuses without backup tick, exact text, right password, or when the records changed", async () => {
    const input = { mode: "range", from: "2026-03-01", to: "2026-03-31", branchId: null };
    expect((await runCleanup(admin, input, { ...ok({ sales: 2, deliveries: 0 }), backupTaken: false })).ok).toBe(false);
    expect((await runCleanup(admin, input, { ...ok({ sales: 2, deliveries: 0 }), text: "delete" })).ok).toBe(false);
    expect((await runCleanup(admin, input, { ...ok({ sales: 2, deliveries: 0 }), password: "wrong" })).ok).toBe(false);
    const stale = await runCleanup(admin, input, ok({ sales: 1, deliveries: 0 }));
    expect(!stale.ok && stale.error).toMatch(/changed/);
    expect(await db.sale.count()).toBe(4);
  });

  it("backup holds the records and never a password hash", async () => {
    const b = await buildBackup({ from: "2026-03-01", to: "2026-03-31" });
    expect(b.sales).toHaveLength(2);
    expect(b.sales[0].refunds).toHaveLength(1);
    expect(JSON.stringify(b)).not.toContain("passwordHash");
    expect(JSON.stringify(b)).not.toContain(await db.user.findFirstOrThrow().then((u) => u.passwordHash));
  });

  it("date range: deletes only those invoices (with lines, payments, returns, edits); stock and other records untouched; logged", async () => {
    const before = await stockNow();
    const movements = await db.stockMovement.count();
    const r = await runCleanup(admin, { mode: "range", from: "2026-03-01", to: "2026-03-31", branchId: null }, ok({ sales: 2, deliveries: 0 }));
    expect(r).toEqual({ ok: true, deleted: { sales: 2, deliveries: 0, stockHistory: 0 } });
    expect((await db.sale.findMany({ select: { id: true } })).map((s) => s.id).sort()).toEqual(sales.slice(2).sort());
    expect(await db.refund.count()).toBe(0);
    expect(await db.invoiceEdit.count()).toBe(0);
    expect(await db.saleItem.count({ where: { saleId: { in: sales.slice(0, 2) } } })).toBe(0);
    expect(await stockNow()).toBe(before);
    expect(await db.stockMovement.count()).toBe(movements); // history kept, link cleared
    expect(await db.deliveryOrder.count()).toBe(1);
    expect(await db.user.count()).toBe(3);
    expect(await db.product.count()).toBe(1);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "data.delete" } });
    expect(log.metadata).toMatchObject({ sales: 2, receiptNos: ["LHR-000001", "LHR-000002"] });
  });

  it("selected: deletes exactly the ticked invoice and order", async () => {
    const r = await runCleanup(admin, { mode: "selected", saleIds: [sales[2]], deliveryIds: [ids.order] }, ok({ sales: 1, deliveries: 1 }));
    expect(r.ok).toBe(true);
    expect((await db.sale.findMany()).map((s) => s.id)).toEqual([sales[3]]);
    expect(await db.deliveryOrder.count()).toBe(0);
  });

  it("everything: needs DELETE ALL DATA; optional stock history clear keeps current stock", async () => {
    const before = await stockNow();
    expect((await runCleanup(admin, { mode: "all", clearStockHistory: true }, ok({ sales: 1, deliveries: 0 }))).ok).toBe(false);
    const r = await runCleanup(admin, { mode: "all", clearStockHistory: true }, { ...ok({ sales: 1, deliveries: 0 }), text: "DELETE ALL DATA" });
    expect(r.ok && r.deleted.sales).toBe(1);
    expect(await db.sale.count()).toBe(0);
    expect(await db.stockMovement.count()).toBe(0);
    expect(await stockNow()).toBe(before);
    expect(await db.branch.count()).toBe(1);
    expect(await db.auditLog.count({ where: { action: "data.delete_all" } })).toBe(1);
  });
});
