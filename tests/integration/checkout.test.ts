import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { checkout } from "@/features/billing/checkout";
import type { Actor } from "@/lib/permissions";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const ids: Record<string, string> = {};
let cashier: Actor;
let manager: Actor;
let otherCashier: Actor;

beforeAll(async () => {
  await db.$executeRawUnsafe(`TRUNCATE "Sale","SaleItem","Payment","AuditLog","BranchPrice","ProductBarcode","ProductVariant","Product","Category","UserBranch","User","Branch","Setting" CASCADE`);
  ids.lhr = (await db.branch.create({ data: { code: "LHR", name: "Lahore", city: "Lahore" } })).id;
  ids.fsd = (await db.branch.create({ data: { code: "FSD", name: "Faisalabad", city: "Faisalabad" } })).id;
  const mk = async (username: string, role: "CASHIER" | "BRANCH_MANAGER", branch: string) =>
    (await db.user.create({ data: { username, name: username, role, passwordHash: "x", branches: { create: [{ branchId: branch }] } } })).id;
  cashier = { id: await mk("ali", "CASHIER", ids.lhr), role: "CASHIER", branchIds: [ids.lhr] };
  manager = { id: await mk("sana", "BRANCH_MANAGER", ids.lhr), role: "BRANCH_MANAGER", branchIds: [ids.lhr] };
  otherCashier = { id: await mk("bilal", "CASHIER", ids.fsd), role: "CASHIER", branchIds: [ids.fsd] };
  ids.fish = (await db.product.create({ data: { code: "RAHU", name: "Rahu Fish", unit: "KG", price: "800", allowDecimal: true } })).id;
  ids.nug = (await db.product.create({ data: { code: "NUG", name: "Nuggets", unit: "PACKET", price: "450" } })).id;
  ids.open = (await db.product.create({ data: { code: "DAILY", name: "Daily Catch", unit: "KG", allowDecimal: true } })).id;
  const kb = await db.product.create({ data: { code: "KEB", name: "Kebab", unit: "PACKET", price: "500", variants: { create: [{ name: "Pack of 6", price: "520" }, { name: "Pack of 12" }] } }, include: { variants: true } });
  ids.keb = kb.id;
  ids.keb6 = kb.variants.find((v) => v.name === "Pack of 6")!.id;
  ids.keb12 = kb.variants.find((v) => v.name === "Pack of 12")!.id;
});
afterAll(() => db.$disconnect());

const bill = (over: Record<string, unknown> = {}) => ({
  idempotencyKey: randomUUID(),
  lines: [
    { productId: ids.fish, variantId: null, quantity: "1.75", openPrice: null },
    { productId: ids.nug, variantId: null, quantity: "2", openPrice: null },
  ],
  discount: null,
  payments: [{ method: "CASH", amount: "5000" }],
  ...over,
});

describe("checkout", () => {
  it("1.75 kg fish + 2 nuggets, cash 5000 → Rs 2,300, change 2,700, saved once with snapshots", async () => {
    const r = await checkout(cashier, ids.lhr, bill());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.sale.receiptNo).toBe("LHR-000001");
    expect(r.sale.grandTotal).toBe("2300.00");
    expect(r.sale.changeDue).toBe("2700.00");
    const s = await db.sale.findUniqueOrThrow({ where: { id: r.sale.id }, include: { items: { orderBy: { sortOrder: "asc" } }, payments: true } });
    expect(s.items.map((i) => [i.name, i.quantity.toFixed(3), i.unitPrice.toFixed(2), i.lineTotal.toFixed(2)])).toEqual([
      ["Rahu Fish", "1.750", "800.00", "1400.00"],
      ["Nuggets", "2.000", "450.00", "900.00"],
    ]);
    expect(s.payments).toHaveLength(1);
  });

  it("the same idempotency key never creates a second sale (retry, double tap, concurrent)", async () => {
    const b = bill();
    const results = await Promise.all([checkout(cashier, ids.lhr, b), checkout(cashier, ids.lhr, b), checkout(cashier, ids.lhr, b)]);
    const nos = new Set(results.map((r) => (r.ok ? r.sale.receiptNo : r.error)));
    expect(nos.size).toBe(1);
    expect(await db.sale.count({ where: { idempotencyKey: b.idempotencyKey } })).toBe(1);
    const again = await checkout(cashier, ids.lhr, b);
    expect(again.ok && again.sale.duplicate).toBe(true);
  });

  it("ignores any price the till sends; uses branch override > variant > product", async () => {
    await db.branchPrice.create({ data: { branchId: ids.lhr, productId: ids.fish, variantKey: "", price: "850" } });
    const r = await checkout(cashier, ids.lhr, bill({ lines: [{ productId: ids.fish, variantId: null, quantity: "1", openPrice: "1" }] }));
    expect(r.ok && r.sale.grandTotal).toBe("850.00");
    const v = await checkout(cashier, ids.lhr, bill({ lines: [{ productId: ids.keb, variantId: ids.keb6, quantity: "1", openPrice: null }, { productId: ids.keb, variantId: ids.keb12, quantity: "1", openPrice: null }] }));
    expect(v.ok && v.sale.grandTotal).toBe("1020.00"); // 520 + 500 (variant without price → product price)
    const noVariant = await checkout(cashier, ids.lhr, bill({ lines: [{ productId: ids.keb, variantId: null, quantity: "1", openPrice: null }] }));
    expect(noVariant.ok).toBe(false);
  });

  it("changing a product price later does not change past receipts", async () => {
    const r = await checkout(cashier, ids.lhr, bill({ lines: [{ productId: ids.nug, variantId: null, quantity: "1", openPrice: null }] }));
    await db.product.update({ where: { id: ids.nug }, data: { price: "999" } });
    const item = await db.saleItem.findFirstOrThrow({ where: { saleId: r.ok ? r.sale.id : "" } });
    expect(item.unitPrice.toFixed(2)).toBe("450.00");
    await db.product.update({ where: { id: ids.nug }, data: { price: "450" } });
  });

  it("open-price items need a price from the till", async () => {
    const no = await checkout(cashier, ids.lhr, bill({ lines: [{ productId: ids.open, variantId: null, quantity: "1.2", openPrice: null }] }));
    expect(no.ok).toBe(false);
    const yes = await checkout(cashier, ids.lhr, bill({ lines: [{ productId: ids.open, variantId: null, quantity: "1.2", openPrice: "700" }] }));
    expect(yes.ok && yes.sale.grandTotal).toBe("840.00");
  });

  it("discount rules: cashier limited by settings, manager may override", async () => {
    const disc = { discount: { type: "AMOUNT", value: "100" } };
    const c = await checkout(cashier, ids.lhr, bill(disc));
    expect(c.ok).toBe(false); // default cashier limit 0 %
    await db.setting.create({ data: { key: "pos", value: { cashierMaxDiscountPercent: 5 } } });
    expect((await checkout(cashier, ids.lhr, bill(disc))).ok).toBe(true); // 100 of 2300 = 4.3 %
    expect((await checkout(cashier, ids.lhr, bill({ discount: { type: "PERCENT", value: "10" } }))).ok).toBe(false);
    const m = await checkout(manager, ids.lhr, bill({ discount: { type: "PERCENT", value: "10" } }));
    // Lahore fish price is now 850 (override above): 1.75×850 + 2×450 = 2,387.50; −10 % = 2,148.75 → Rs 2,149 (rounding to Rs 1)
    expect(m.ok && m.sale.grandTotal).toBe("2149.00");
  });

  it("refuses short payment, non-cash over-payment, bad quantities, other branches and unavailable items", async () => {
    expect((await checkout(cashier, ids.lhr, bill({ payments: [{ method: "CASH", amount: "100" }] }))).ok).toBe(false);
    expect((await checkout(cashier, ids.lhr, bill({ payments: [{ method: "CARD", amount: "9999" }] }))).ok).toBe(false);
    expect((await checkout(cashier, ids.lhr, bill({ lines: [{ productId: ids.nug, variantId: null, quantity: "1.5", openPrice: null }] }))).ok).toBe(false);
    expect((await checkout(otherCashier, ids.lhr, bill())).ok).toBe(false);
    await db.branchPrice.create({ data: { branchId: ids.fsd, productId: ids.nug, variantKey: "", isAvailable: false } });
    const r = await checkout(otherCashier, ids.fsd, bill({ lines: [{ productId: ids.nug, variantId: null, quantity: "1", openPrice: null }] }));
    expect(r.ok).toBe(false);
  });

  it("refuses when the total shown to the customer differs from current prices", async () => {
    const r = await checkout(cashier, ids.lhr, bill({ lines: [{ productId: ids.nug, variantId: null, quantity: "1", openPrice: null }], expectedTotal: "400.00" }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.pricesChanged).toBe(true);
    const ok = await checkout(cashier, ids.lhr, bill({ lines: [{ productId: ids.nug, variantId: null, quantity: "1", openPrice: null }], expectedTotal: "450.00" }));
    expect(ok.ok).toBe(true);
  });

  it("split payment: wallet + cash with change", async () => {
    // 2,387.50 → 2,388 payable; 2,000 wallet + 500 cash → change 112
    const r = await checkout(cashier, ids.lhr, bill({ payments: [{ method: "MOBILE_WALLET", amount: "2000", reference: "JC-123" }, { method: "CASH", amount: "500" }] }));
    expect(r.ok && r.sale.grandTotal).toBe("2388.00");
    expect(r.ok && r.sale.changeDue).toBe("112.00");
  });

  it("20 cashiers checking out at once get 20 distinct receipt numbers", async () => {
    const before = await db.sale.count();
    const rs = await Promise.all(Array.from({ length: 20 }, () => checkout(cashier, ids.lhr, bill())));
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(new Set(rs.map((r) => (r.ok ? r.sale.receiptNo : ""))).size).toBe(20);
    expect(await db.sale.count()).toBe(before + 20);
  });
});
