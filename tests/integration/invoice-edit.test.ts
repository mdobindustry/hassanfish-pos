import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { checkout } from "@/features/billing/checkout";
import { createDeliveryOrder, updateDeliveryOrder } from "@/features/delivery/service";
import { assignStock, returnItems, voidSale } from "@/features/inventory/service";
import { editDeliveryOrder, editSale } from "@/features/invoices/edit";
import type { Actor } from "@/lib/permissions";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const ids: Record<string, string> = {};
let admin: Actor, manager: Actor, cashier: Actor;

beforeAll(async () => {
  await db.$executeRawUnsafe(`TRUNCATE "InvoiceEdit","StockMovement","StockTransfer","BranchStock","DeliveryOrder","DeliveryOrderItem","Refund","Sale","SaleItem","Payment","AuditLog","BranchPrice","ProductBarcode","ProductVariant","Product","Category","UserBranch","User","Branch","Setting" CASCADE`);
  ids.lhr = (await db.branch.create({ data: { code: "LHR", name: "Lahore", city: "Lahore" } })).id;
  const mk = async (username: string, role: "SUPER_ADMIN" | "CASHIER" | "BRANCH_MANAGER", branch?: string) =>
    (await db.user.create({ data: { username, name: username, role, passwordHash: "x", ...(branch && { branches: { create: [{ branchId: branch }] } }) } })).id;
  admin = { id: await mk("owner", "SUPER_ADMIN"), role: "SUPER_ADMIN", branchIds: [] };
  manager = { id: await mk("sana", "BRANCH_MANAGER", ids.lhr), role: "BRANCH_MANAGER", branchIds: [ids.lhr] };
  cashier = { id: await mk("ali", "CASHIER", ids.lhr), role: "CASHIER", branchIds: [ids.lhr] };
  ids.fish = (await db.product.create({ data: { code: "RAHU", name: "Rahu Fish", unit: "KG", price: "800", allowDecimal: true } })).id;
  ids.nug = (await db.product.create({ data: { code: "NUG", name: "Nuggets", unit: "PACKET", price: "450" } })).id;
  ids.prawn = (await db.product.create({ data: { code: "PRN", name: "Prawns", unit: "KG", price: "2000", allowDecimal: true } })).id;
  const a = await assignStock(admin, { idempotencyKey: randomUUID(), branchId: ids.lhr, lines: [{ productId: ids.nug, variantId: null, quantity: "100" }, { productId: ids.fish, variantId: null, quantity: "50" }, { productId: ids.prawn, variantId: null, quantity: "10" }] });
  if (!a.ok) throw new Error(a.error);
});
afterAll(() => db.$disconnect());

const stock = async (productId: string) => (await db.branchStock.findUniqueOrThrow({ where: { branchId_productId_variantKey: { branchId: ids.lhr, productId, variantKey: "" } } })).quantity.toString();
const items = (saleId: string) => db.saleItem.findMany({ where: { saleId }, orderBy: { sortOrder: "asc" } });

async function sale(lines: { productId: string; quantity: string }[], amount: string) {
  const r = await checkout(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: lines.map((l) => ({ ...l, variantId: null, openPrice: null })), discount: null, payments: [{ method: "CASH", amount }] });
  if (!r.ok) throw new Error(r.error);
  return r.sale.id;
}

describe("invoice editing", () => {
  it("5 → 3 packets: totals recalculated, 2 packets back in stock, once; history keeps before/after", async () => {
    const id = await sale([{ productId: ids.nug, quantity: "5" }], "2250");
    expect(await stock(ids.nug)).toBe("95");
    const [line] = await items(id);
    const input = { version: 0, reason: "Customer took 3 only", discount: "0", lines: [{ itemId: line.id, productId: null, variantId: null, quantity: "3", openPrice: null }], payments: [{ method: "CASH", amount: "1350" }] };
    // A double submit applies once; the second sees a stale version.
    const [a, b] = await Promise.all([editSale(admin, id, input), editSale(admin, id, input)]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(await stock(ids.nug)).toBe("97");
    const s = await db.sale.findUniqueOrThrow({ where: { id }, include: { items: true, payments: true } });
    expect(s.grandTotal.toFixed(2)).toBe("1350.00");
    expect(s.amountPaid.toFixed(2)).toBe("1350.00");
    expect(s.editCount).toBe(1);
    expect(s.items.map((i) => i.quantity.toFixed(3))).toEqual(["3.000"]);
    const edit = await db.invoiceEdit.findFirstOrThrow({ where: { saleId: id }, include: { movements: true } });
    expect(edit).toMatchObject({ editNo: 1, reason: "Customer took 3 only", editedById: admin.id });
    expect((edit.before as { grandTotal: string }).grandTotal).toBe("2250.00");
    expect((edit.after as { grandTotal: string }).grandTotal).toBe("1350.00");
    expect(edit.movements.map((m) => [m.type, m.quantity.toString()])).toEqual([["SALE_EDIT", "2"]]);
    expect(await db.auditLog.count({ where: { action: "sale.edit", entityId: id } })).toBe(1);
  });

  it("add and remove items: stock follows each product; existing prices kept; payment must cover the total", async () => {
    const id = await sale([{ productId: ids.nug, quantity: "2" }, { productId: ids.fish, quantity: "1.5" }], "2100");
    expect([await stock(ids.nug), await stock(ids.fish)]).toEqual(["95", "48.5"]);
    await db.product.update({ where: { id: ids.nug }, data: { price: "500" } }); // later price change must not reprice the old line
    const [nug] = await items(id);
    const lines = [
      { itemId: nug.id, productId: null, variantId: null, quantity: "4", openPrice: null },
      { itemId: null, productId: ids.prawn, variantId: null, quantity: "0.5", openPrice: null },
    ];
    const short = await editSale(admin, id, { version: 0, reason: "Changed order", discount: "0", lines, payments: [{ method: "CASH", amount: "100" }] });
    expect(short.ok).toBe(false);
    const r = await editSale(admin, id, { version: 0, reason: "Changed order", discount: "100", lines, payments: [{ method: "EASYPAISA", amount: "2700", reference: "TX1" }] });
    expect(r).toEqual({ ok: true, editNo: 1 });
    const s = await db.sale.findUniqueOrThrow({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } }, payments: true } });
    expect(s.items.map((i) => [i.name, i.quantity.toFixed(3), i.unitPrice.toFixed(2)])).toEqual([["Nuggets", "4.000", "450.00"], ["Prawns", "0.500", "2000.00"]]);
    expect(s.grandTotal.toFixed(2)).toBe("2700.00"); // 1800 + 1000 − 100
    expect(s.payments.map((p) => p.method)).toEqual(["EASYPAISA"]);
    expect([await stock(ids.nug), await stock(ids.fish), await stock(ids.prawn)]).toEqual(["93", "50", "9.5"]);
    await db.product.update({ where: { id: ids.nug }, data: { price: "450" } });
  });

  it("cancelling an edited invoice returns what is on it now (no double count)", async () => {
    const id = await sale([{ productId: ids.nug, quantity: "5" }], "2250");
    const before = Number(await stock(ids.nug));
    const [line] = await items(id);
    expect((await editSale(admin, id, { version: 0, reason: "Fix qty", discount: "0", lines: [{ itemId: line.id, productId: null, variantId: null, quantity: "2", openPrice: null }], payments: [{ method: "CASH", amount: "900" }] })).ok).toBe(true);
    expect(Number(await stock(ids.nug))).toBe(before + 3);
    expect((await voidSale(manager, id, "Wrong bill")).ok).toBe(true);
    expect(Number(await stock(ids.nug))).toBe(before + 5); // back to where it was before the sale
  });

  it("only the admin; never cancelled or returned bills; stale versions refused", async () => {
    const id = await sale([{ productId: ids.nug, quantity: "2" }], "900");
    const [line] = await items(id);
    const input = (version: number) => ({ version, reason: "Fix", discount: "0", lines: [{ itemId: line.id, productId: null, variantId: null, quantity: "1", openPrice: null }], payments: [{ method: "CASH", amount: "450" }] });
    expect((await editSale(manager, id, input(0))).ok).toBe(false);
    expect((await editSale(cashier, id, input(0))).ok).toBe(false);
    expect((await editSale(admin, id, input(3))).ok).toBe(false);
    expect((await editSale(admin, id, { ...input(0), reason: "" })).ok).toBe(false);
    expect((await editSale(admin, id, { ...input(0), lines: [{ ...input(0).lines[0], quantity: "1.5" }] })).ok).toBe(false); // packets are whole
    expect((await returnItems(manager, { saleId: id, reason: "Bad fish", lines: [{ saleItemId: line.id, quantity: "1" }] })).ok).toBe(true);
    const afterReturn = await editSale(admin, id, input(0));
    expect(!afterReturn.ok && afterReturn.error).toMatch(/returns/);
    const v = await sale([{ productId: ids.nug, quantity: "1" }], "450");
    expect((await voidSale(manager, v, "Wrong bill")).ok).toBe(true);
    const [vl] = await items(v);
    const r = await editSale(admin, v, { ...input(0), lines: [{ itemId: vl.id, productId: null, variantId: null, quantity: "1", openPrice: null }] });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/cancelled/);
  });
});

describe("delivery order editing", () => {
  const customer = { customerName: "Ayesha Khan", customerPhone: "0300 1234567", receiverPhone: "", address: "House 12, Street 4, Shaukat Town, Lahore", locationUrl: "", service: "BYKEA", serviceOther: "", riderName: "", riderPhone: "", riderVehicle: "", pickupAddress: "", pickupLocationUrl: "", note: "" };

  it("COD → advance paid: fare-only collect; quantities and stock updated; customer changes logged", async () => {
    const r = await createDeliveryOrder(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [{ productId: ids.nug, variantId: null, quantity: "5", openPrice: null }], discount: null, customer: { ...customer, paymentMethod: "CASH", paymentStatus: "COLLECT", deliveryFare: "200" } });
    if (!r.ok) throw new Error(r.error);
    const o0 = await db.deliveryOrder.findUniqueOrThrow({ where: { id: r.order.id }, include: { items: true } });
    expect(o0.collectAmount.toFixed(2)).toBe("2450.00");
    const before = Number(await stock(ids.nug));
    const res = await editDeliveryOrder(admin, o0.id, {
      version: 0,
      reason: "Customer paid by JazzCash, 3 packets",
      discount: "0",
      lines: [{ itemId: o0.items[0].id, productId: null, variantId: null, quantity: "3", openPrice: null }],
      payMode: "JAZZCASH",
      cashReceived: false,
      customer: { ...customer, address: "House 14, Street 4, Shaukat Town, Lahore", riderVehicle: "lez-1234", deliveryFare: "250" },
    });
    expect(res).toEqual({ ok: true, editNo: 1 });
    const o = await db.deliveryOrder.findUniqueOrThrow({ where: { id: o0.id } });
    expect(o).toMatchObject({ cashOnDelivery: false, paymentMethod: "JAZZCASH", paymentStatus: "PAID", riderVehicle: "LEZ-1234", address: "House 14, Street 4, Shaukat Town, Lahore", editCount: 1 });
    expect(o.grandTotal.toFixed(2)).toBe("1350.00");
    expect(o.collectAmount.toFixed(2)).toBe("250.00");
    expect(Number(await stock(ids.nug))).toBe(before + 2);
    const e = await db.invoiceEdit.findFirstOrThrow({ where: { deliveryOrderId: o.id } });
    expect((e.before as { address: string }).address).toContain("House 12");
    expect((e.after as { collectAmount: string }).collectAmount).toBe("250.00");
    // Cancelling the order now returns 3, not 5.
    expect((await updateDeliveryOrder(admin, o.id, { status: "CANCELLED" })).ok).toBe(true);
    expect(Number(await stock(ids.nug))).toBe(before + 5);
    expect((await editDeliveryOrder(admin, o.id, { version: 1, reason: "again", discount: "0", lines: [{ itemId: null, productId: ids.nug, variantId: null, quantity: "1", openPrice: null }], payMode: "COD", customer: { ...customer, deliveryFare: "0" } })).ok).toBe(false);
  });

  it("bad customer details come back per field", async () => {
    const r = await createDeliveryOrder(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [{ productId: ids.nug, variantId: null, quantity: "1", openPrice: null }], discount: null, customer: { ...customer, paymentMethod: "CASH", paymentStatus: "COLLECT", deliveryFare: "0" } });
    if (!r.ok) throw new Error(r.error);
    const item = await db.deliveryOrderItem.findFirstOrThrow({ where: { orderId: r.order.id } });
    const res = await editDeliveryOrder(admin, r.order.id, { version: 0, reason: "fix phone", discount: "0", lines: [{ itemId: item.id, productId: null, variantId: null, quantity: "1", openPrice: null }], payMode: "COD", customer: { ...customer, customerPhone: "abc", deliveryFare: "0" } });
    expect(res.ok).toBe(false);
    expect(!res.ok && res.fieldErrors?.customerPhone).toBeTruthy();
  });
});
