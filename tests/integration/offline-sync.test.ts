import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { syncOfflineSale } from "@/features/billing/offline-sync";
import type { Actor } from "@/lib/permissions";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const ids: Record<string, string> = {};
let cashier: Actor;
let other: Actor;
const now = new Date();

beforeAll(async () => {
  await db.$executeRawUnsafe(`TRUNCATE "Sale","SaleItem","Payment","AuditLog","BranchPrice","ProductBarcode","ProductVariant","Product","Category","UserBranch","User","Branch","Setting" CASCADE`);
  ids.lhr = (await db.branch.create({ data: { code: "LHR", name: "Lahore", city: "Lahore" } })).id;
  ids.fsd = (await db.branch.create({ data: { code: "FSD", name: "Faisalabad", city: "Faisalabad" } })).id;
  cashier = { id: (await db.user.create({ data: { username: "ali", name: "Ali", role: "CASHIER", passwordHash: "x", branches: { create: [{ branchId: ids.lhr }] } } })).id, role: "CASHIER", branchIds: [ids.lhr] };
  other = { id: (await db.user.create({ data: { username: "bilal", name: "Bilal", role: "CASHIER", passwordHash: "x", branches: { create: [{ branchId: ids.fsd }] } } })).id, role: "CASHIER", branchIds: [ids.fsd] };
  ids.fish = (await db.product.create({ data: { code: "RAHU", name: "Rahu Fish", unit: "KG", price: "800", allowDecimal: true } })).id;
  ids.nug = (await db.product.create({ data: { code: "NUG", name: "Nuggets", unit: "PACKET", price: "450" } })).id;
});
afterAll(() => db.$disconnect());

const sale = (over: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  branchId: ids.lhr,
  soldAt: new Date(now.getTime() - 60 * 60 * 1000).toISOString(),
  lines: [
    { productId: ids.fish, variantId: null, quantity: "1.750", unitPrice: "800" },
    { productId: ids.nug, variantId: null, quantity: "2.000", unitPrice: "450" },
  ],
  discount: null,
  taxPercent: 0,
  rounding: "NEAREST_1",
  payments: [{ method: "CASH", amount: "3000" }],
  grandTotal: "2300.00",
  ...over,
});

describe("offline sale sync (POST /api/pos/sales)", () => {
  it("stores the sale once, at the time it was sold, marked offline", async () => {
    const s = sale();
    const r = await syncOfflineSale(cashier, s, now);
    expect(r.ok).toBe(true);
    const row = await db.sale.findUniqueOrThrow({ where: { idempotencyKey: s.id }, include: { items: true } });
    expect(row.offline).toBe(true);
    expect(row.syncedAt?.getTime()).toBe(now.getTime());
    expect(row.createdAt.toISOString()).toBe(s.soldAt);
    expect(row.grandTotal.toFixed(2)).toBe("2300.00");
    expect(row.changeDue.toFixed(2)).toBe("700.00");
    expect(row.receiptNo).toBe("LHR-000001");
  });

  it("is idempotent: the same id sent again (or concurrently) never creates a second sale", async () => {
    const s = sale();
    const rs = await Promise.all([syncOfflineSale(cashier, s, now), syncOfflineSale(cashier, s, now), syncOfflineSale(cashier, s, now)]);
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(new Set(rs.map((r) => (r.ok ? r.sale.receiptNo : ""))).size).toBe(1);
    const again = await syncOfflineSale(cashier, s, now);
    expect(again.ok && again.sale.duplicate).toBe(true);
    expect(await db.sale.count({ where: { idempotencyKey: s.id } })).toBe(1);
  });

  it("keeps the price the customer paid but flags the difference from today's price", async () => {
    await db.product.update({ where: { id: ids.nug }, data: { price: "500" } });
    const s = sale();
    const r = await syncOfflineSale(cashier, s, now);
    expect(r.ok).toBe(true);
    const row = await db.sale.findUniqueOrThrow({ where: { idempotencyKey: s.id } });
    expect(row.grandTotal.toFixed(2)).toBe("2300.00");
    expect(row.note).toContain("Nuggets (450.00 vs 500.00)");
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityId: row.id, action: "sale.sync_offline" } });
    expect(JSON.stringify(audit.metadata)).toContain("priceMismatches");
    await db.product.update({ where: { id: ids.nug }, data: { price: "450" } });
  });

  it("accepts items archived since the sale (they were on sale on the device)", async () => {
    await db.product.update({ where: { id: ids.nug }, data: { isActive: false, archivedAt: new Date() } });
    expect((await syncOfflineSale(cashier, sale(), now)).ok).toBe(true);
    await db.product.update({ where: { id: ids.nug }, data: { isActive: true, archivedAt: null } });
  });

  it("refuses: other branch, wrong total, discount over the limit, short payment, future time, bad quantity", async () => {
    expect((await syncOfflineSale(other, sale(), now)).ok).toBe(false);
    expect((await syncOfflineSale(cashier, sale({ grandTotal: "100.00" }), now)).ok).toBe(false);
    expect((await syncOfflineSale(cashier, sale({ discount: { type: "AMOUNT", value: "300" }, grandTotal: "2000.00" }), now)).ok).toBe(false);
    expect((await syncOfflineSale(cashier, sale({ payments: [{ method: "CASH", amount: "100" }] }), now)).ok).toBe(false);
    expect((await syncOfflineSale(cashier, sale({ soldAt: new Date(now.getTime() + 3600_000).toISOString() }), now)).ok).toBe(false);
    expect((await syncOfflineSale(cashier, sale({ lines: [{ productId: ids.nug, variantId: null, quantity: "1.5", unitPrice: "450" }], grandTotal: "675.00" }), now)).ok).toBe(false);
    const r = await syncOfflineSale(cashier, sale({ id: "not-a-uuid" }), now);
    expect(r.ok).toBe(false);
  });

  it("another user cannot reuse someone else's sale id", async () => {
    const s = sale();
    await syncOfflineSale(cashier, s, now);
    const r = await syncOfflineSale({ ...other, branchIds: [ids.lhr, ids.fsd] }, s, now);
    expect(r.ok).toBe(false);
  });
});
