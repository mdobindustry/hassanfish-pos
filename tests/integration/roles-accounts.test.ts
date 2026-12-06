import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { checkout } from "@/features/billing/checkout";
import { assignStock } from "@/features/inventory/service";
import { cancelTicket, createTicket, myTickets, openTickets } from "@/features/orders/service";
import { createDeliveryOrder } from "@/features/delivery/service";
import { balances, cancelOrder, createAccountOrder, editOrder, fulfilOrder, recordPayment, saveAccount, voidPayment, accountsReport } from "@/features/accounts/service";
import type { Actor } from "@/lib/permissions";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const ids: Record<string, string> = {};
let admin: Actor, manager: Actor, cashier: Actor, taker: Actor, other: Actor;

beforeAll(async () => {
  await db.$executeRawUnsafe(
    `TRUNCATE "AccountPayment","AccountOrderItem","AccountOrder","BusinessAccount","OrderTicket","StockMovement","StockTransfer","BranchStock","DeliveryOrder","DeliveryOrderItem","Refund","Sale","SaleItem","Payment","AuditLog","BranchPrice","ProductBarcode","ProductVariant","Product","Category","UserBranch","User","Branch","Setting" CASCADE`,
  );
  ids.lhr = (await db.branch.create({ data: { code: "LHR", name: "Lahore", city: "Lahore" } })).id;
  ids.fsd = (await db.branch.create({ data: { code: "FSD", name: "Faisalabad", city: "Faisalabad" } })).id;
  const mk = async (username: string, role: "SUPER_ADMIN" | "CASHIER" | "BRANCH_MANAGER" | "ORDER_TAKER", branch?: string) =>
    (await db.user.create({ data: { username, name: username, role, passwordHash: "x", ...(branch && { branches: { create: [{ branchId: branch }] } }) } })).id;
  admin = { id: await mk("owner", "SUPER_ADMIN"), role: "SUPER_ADMIN", branchIds: [] };
  manager = { id: await mk("sana", "BRANCH_MANAGER", ids.lhr), role: "BRANCH_MANAGER", branchIds: [ids.lhr] };
  cashier = { id: await mk("ali", "CASHIER", ids.lhr), role: "CASHIER", branchIds: [ids.lhr] };
  // Ticket-only order taker (billing revoked): orders go to the cashier.
  taker = { id: await mk("waiter", "ORDER_TAKER", ids.lhr), role: "ORDER_TAKER", branchIds: [ids.lhr], revokes: ["pos.sell"] };
  other = { id: await mk("bilal", "BRANCH_MANAGER", ids.fsd), role: "BRANCH_MANAGER", branchIds: [ids.fsd] };
  const cat = (await db.category.create({ data: { name: "Fresh Fish" } })).id;
  ids.fish = (await db.product.create({ data: { code: "RAHU", name: "Rahu Fish", unit: "KG", price: "800", allowDecimal: true, categoryId: cat } })).id;
  ids.prawn = (await db.product.create({ data: { code: "PRWN", name: "Prawns", unit: "KG", price: "2400", allowDecimal: true, categoryId: cat } })).id;
  ids.nug = (await db.product.create({ data: { code: "NUG", name: "Nuggets", unit: "PACKET", price: "450" } })).id;
  for (const branchId of [ids.lhr, ids.fsd])
    await assignStock(admin, { idempotencyKey: randomUUID(), branchId, lines: [{ productId: ids.fish, variantId: null, quantity: "100" }, { productId: ids.prawn, variantId: null, quantity: "50" }, { productId: ids.nug, variantId: null, quantity: "100" }] });
});
afterAll(() => db.$disconnect());

const stock = async (branchId: string, productId: string) => (await db.branchStock.findUnique({ where: { branchId_productId_variantKey: { branchId, productId, variantKey: "" } } }))?.quantity.toString();
const line = (productId: string, quantity: string) => ({ productId, variantId: null, quantity, openPrice: null });

describe("order taker → cashier tickets", () => {
  it("an order taker sends an order; it moves no stock; retries make one ticket; the cashier sees it", async () => {
    const input = { idempotencyKey: randomUUID(), kind: "IN_STORE", lines: [line(ids.fish, "2"), line(ids.nug, "3")], note: "Table 4" };
    const [a, b] = await Promise.all([createTicket(taker, ids.lhr, input), createTicket(taker, ids.lhr, input)]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok) throw new Error(a.error);
    expect(a.ticket.estimatedTotal).toBe("2950.00");
    expect(await db.orderTicket.count()).toBe(1);
    expect(await stock(ids.lhr, ids.fish)).toBe("100");
    ids.ticket = a.ticket.id;
    expect((await openTickets(cashier, ids.lhr)).map((t) => t.id)).toEqual([a.ticket.id]);
    expect(await openTickets(taker, ids.lhr)).toEqual([]); // order takers do not see the cashier queue
    expect((await myTickets(taker, ids.lhr)).length).toBe(1);
  });

  it("ticket-only order takers cannot bill, and cannot send orders for another branch; delivery needs a phone number", async () => {
    const r = await checkout(taker, ids.lhr, { idempotencyKey: randomUUID(), lines: [line(ids.nug, "1")], discount: null, payments: [{ method: "CASH", amount: "450" }] });
    expect(r.ok).toBe(false);
    expect((await createTicket(taker, ids.fsd, { idempotencyKey: randomUUID(), kind: "IN_STORE", lines: [line(ids.nug, "1")] })).ok).toBe(false);
    const d = await createTicket(taker, ids.lhr, { idempotencyKey: randomUUID(), kind: "DELIVERY", lines: [line(ids.nug, "1")] });
    expect(d.ok).toBe(false);
    if (!d.ok) expect(Object.keys(d.fieldErrors ?? {})).toEqual(["customerPhone"]);
  });

  it("the cashier bills the ticket once: stock moves with the sale, a second bill of the same ticket is refused", async () => {
    const bill = (key = randomUUID()) => ({ idempotencyKey: key, ticketId: ids.ticket, lines: [line(ids.fish, "2"), line(ids.nug, "3")], discount: null, payments: [{ method: "CASH" as const, amount: "3000" }] });
    const r = await checkout(cashier, ids.lhr, bill());
    expect(r.ok).toBe(true);
    expect(await stock(ids.lhr, ids.fish)).toBe("98");
    const again = await checkout(cashier, ids.lhr, bill());
    expect(again.ok).toBe(false);
    expect(await stock(ids.lhr, ids.fish)).toBe("98");
    const t = await db.orderTicket.findUniqueOrThrow({ where: { id: ids.ticket } });
    expect(t.status).toBe("BILLED");
    expect(t.saleId).toBeTruthy();
    expect((await cancelTicket(taker, ids.ticket)).ok).toBe(false); // billed tickets cannot be cancelled
  });
});

describe("hotel & restaurant accounts", () => {
  it("only admins create accounts; each gets a unique number; names are unique", async () => {
    const base = { name: "Shalimar Hotel", kind: "HOTEL", contactName: "Mr. Khan", phone: "0300-1234567", whatsapp: "", address: "Mall Road", location: "Lahore", mapsUrl: "", openedOn: "2026-11-01", openingBalance: "5000", branchId: ids.lhr, isActive: true, notes: "" };
    expect((await saveAccount(manager, base)).ok).toBe(false);
    const a = await saveAccount(admin, base);
    if (!a.ok) throw new Error(a.error);
    ids.acc = a.id;
    expect((await saveAccount(admin, { ...base, name: "shalimar hotel" })).ok).toBe(false);
    const b = await saveAccount(admin, { ...base, name: "Karachi Biryani House", kind: "RESTAURANT", openingBalance: "0", mapsUrl: "https://maps.app.goo.gl/abc" });
    if (!b.ok) throw new Error(b.error);
    ids.acc2 = b.id;
    const nums = (await db.businessAccount.findMany({ orderBy: { number: "asc" } })).map((x) => x.number);
    expect(new Set(nums).size).toBe(2);
    expect((await saveAccount(admin, { ...base, name: "Bad link", mapsUrl: "javascript:alert(1)" })).ok).toBe(false);
  });

  it("a delivered order deducts stock from its own branch once (retries included) and adds to the balance", async () => {
    const input = {
      idempotencyKey: randomUUID(),
      accountId: ids.acc,
      branchId: ids.lhr,
      orderDate: "2026-12-01",
      fulfil: true,
      items: [
        { productId: ids.fish, variantId: null, quantity: "12.5", unitPrice: "750" },
        { productId: ids.prawn, variantId: null, quantity: "0.25", unitPrice: "2400" },
      ],
      extraCharges: "300",
      extraNote: "Delivery",
      notes: "",
      payment: null,
    };
    const [r1, r2] = await Promise.all([createAccountOrder(manager, input), createAccountOrder(manager, input)]);
    expect(r1.ok && r2.ok).toBe(true);
    if (!r1.ok) throw new Error(r1.error);
    ids.order = r1.id;
    const o = await db.accountOrder.findUniqueOrThrow({ where: { id: r1.id } });
    expect(o.subtotal.toFixed(2)).toBe("9975.00"); // 9375 + 600
    expect(o.total.toFixed(2)).toBe("10275.00");
    expect(await stock(ids.lhr, ids.fish)).toBe("85.5");
    expect(await stock(ids.lhr, ids.prawn)).toBe("49.75");
    expect(await stock(ids.fsd, ids.fish)).toBe("100"); // other branch untouched
    expect(await db.stockMovement.count({ where: { accountOrderId: r1.id } })).toBe(2);
    expect((await balances([ids.acc])).get(ids.acc)?.balance).toBe("15275.00"); // 5000 previous + 10275
  });

  it("branch rules: cashiers and order takers cannot record account orders; managers only for their branch", async () => {
    const input = { idempotencyKey: randomUUID(), accountId: ids.acc, branchId: ids.lhr, orderDate: "2026-12-02", fulfil: true, items: [{ productId: ids.nug, variantId: null, quantity: "1", unitPrice: "450" }], extraCharges: "0", payment: null };
    expect((await createAccountOrder(cashier, input)).ok).toBe(false);
    expect((await createAccountOrder(taker, input)).ok).toBe(false);
    expect((await createAccountOrder(other, input)).ok).toBe(false);
    expect((await createAccountOrder(manager, { ...input, items: [{ productId: ids.nug, variantId: null, quantity: "1.5", unitPrice: "450" }] })).ok).toBe(false); // packets are whole
    expect((await recordPayment(cashier, { idempotencyKey: randomUUID(), accountId: ids.acc, orderId: "", amount: "100", method: "CASH", paidOn: "2026-12-02" })).ok).toBe(false);
  });

  it("a pending order moves no stock until delivered; delivering twice deducts once", async () => {
    const r = await createAccountOrder(manager, { idempotencyKey: randomUUID(), accountId: ids.acc, branchId: ids.lhr, orderDate: "2026-12-03", fulfil: false, items: [{ productId: ids.nug, variantId: null, quantity: "10", unitPrice: "430" }], extraCharges: "0", payment: null });
    if (!r.ok) throw new Error(r.error);
    expect(await stock(ids.lhr, ids.nug)).toBe("97");
    expect((await balances([ids.acc])).get(ids.acc)?.balance).toBe("15275.00"); // not charged yet
    const [a, b] = await Promise.all([fulfilOrder(manager, r.id), fulfilOrder(manager, r.id)]);
    expect([a.ok, b.ok].filter(Boolean).length).toBe(1);
    expect(await stock(ids.lhr, ids.nug)).toBe("87");
    expect((await balances([ids.acc])).get(ids.acc)?.balance).toBe("19575.00");
    ids.pendingOrder = r.id;
  });

  it("correcting a delivered order moves only the difference; a stale version is refused", async () => {
    const o = await db.accountOrder.findUniqueOrThrow({ where: { id: ids.order } });
    const edit = {
      orderId: ids.order,
      editCount: o.editCount,
      orderDate: "2026-12-01",
      items: [
        { productId: ids.fish, variantId: null, quantity: "10", unitPrice: "750" }, // 12.5 → 10: 2.5 back
        { productId: ids.nug, variantId: null, quantity: "2", unitPrice: "450" }, // new item: 2 out; prawns removed: 0.25 back
      ],
      extraCharges: "300",
      extraNote: "Delivery",
      notes: "",
      reason: "Customer returned 2.5 kg",
    };
    const r = await editOrder(manager, edit);
    expect(r.ok).toBe(true);
    expect(await stock(ids.lhr, ids.fish)).toBe("88");
    expect(await stock(ids.lhr, ids.prawn)).toBe("50");
    expect(await stock(ids.lhr, ids.nug)).toBe("85");
    expect((await editOrder(manager, edit)).ok).toBe(false); // same editCount again
    const after = await db.accountOrder.findUniqueOrThrow({ where: { id: ids.order } });
    expect(after.total.toFixed(2)).toBe("8700.00"); // 7500 + 900 + 300
    expect((await balances([ids.acc])).get(ids.acc)?.balance).toBe("18000.00");
  });

  it("payments reduce the balance; several payments allowed; retries count once; voiding restores it", async () => {
    const pay = { idempotencyKey: randomUUID(), accountId: ids.acc, orderId: "", amount: "8000", method: "BANK_TRANSFER", paidOn: "2026-12-04", reference: "TXN-1", notes: "" };
    const [a, b] = await Promise.all([recordPayment(manager, pay), recordPayment(manager, pay)]);
    expect(a.ok && b.ok).toBe(true);
    expect((await balances([ids.acc])).get(ids.acc)?.balance).toBe("10000.00");
    const c = await recordPayment(manager, { ...pay, idempotencyKey: randomUUID(), amount: "2500", method: "CASH", reference: "" });
    if (!c.ok) throw new Error(c.error);
    expect((await balances([ids.acc])).get(ids.acc)?.balance).toBe("7500.00");
    expect((await voidPayment(manager, c.id, "Entered twice")).ok).toBe(false); // admin only
    expect((await voidPayment(admin, c.id, "Entered twice")).ok).toBe(true);
    expect((await voidPayment(admin, c.id, "Entered twice")).ok).toBe(false);
    expect((await balances([ids.acc])).get(ids.acc)?.balance).toBe("10000.00");
    expect(await db.accountPayment.count({ where: { accountId: ids.acc } })).toBe(2); // voided one kept
  });

  it("a payment taken with an order is linked to it and saved in the same step", async () => {
    const r = await createAccountOrder(admin, { idempotencyKey: randomUUID(), accountId: ids.acc2, branchId: ids.fsd, orderDate: "2026-12-05", fulfil: true, items: [{ productId: ids.fish, variantId: null, quantity: "5", unitPrice: "800" }], extraCharges: "0", payment: { amount: "1500", method: "CASH", reference: "" } });
    if (!r.ok) throw new Error(r.error);
    const p = await db.accountPayment.findFirstOrThrow({ where: { orderId: r.id } });
    expect(p.amount.toFixed(2)).toBe("1500.00");
    expect((await balances([ids.acc2])).get(ids.acc2)?.balance).toBe("2500.00");
    expect(await stock(ids.fsd, ids.fish)).toBe("95");
  });

  it("cancelling a delivered order returns its stock once and removes it from the balance", async () => {
    const [a, b] = await Promise.all([cancelOrder(manager, ids.pendingOrder, "Wrong customer"), cancelOrder(manager, ids.pendingOrder, "Wrong customer")]);
    expect([a.ok, b.ok].filter(Boolean).length).toBe(1);
    expect(await stock(ids.lhr, ids.nug)).toBe("95");
    expect((await balances([ids.acc])).get(ids.acc)?.balance).toBe("5700.00");
    expect((await editOrder(manager, { orderId: ids.pendingOrder, editCount: 0, orderDate: "2026-12-03", items: [{ productId: ids.nug, variantId: null, quantity: "1", unitPrice: "1" }], extraCharges: "0", reason: "try" })).ok).toBe(false);
    expect((await cancelOrder(other, ids.order, "nope")).ok).toBe(false); // other branch's manager
  });

  it("the consolidated report matches the ledgers for a date range", async () => {
    const r = await accountsReport("2026-12-02", "2026-12-31", null);
    const shalimar = r.rows.find((x) => x.id === ids.acc)!;
    expect(shalimar.previous).toBe("13700.00"); // 5000 + order of 1 Dec (8700)
    expect(shalimar.purchases).toBe("0.00"); // 3 Dec order was cancelled
    expect(shalimar.paid).toBe("8000.00");
    expect(shalimar.closing).toBe("5700.00");
    expect(r.products.find((p) => p.productId === ids.fish)?._sum.quantity?.toString()).toBe("5"); // only the 5 Dec order is in range
  });
});

describe("one-screen order taker: take the order, record payment, save & print", () => {
  let desk: Actor;
  const delivery = (customer: Record<string, unknown>, key = randomUUID()) => ({
    idempotencyKey: key,
    lines: [line(ids.fish, "3.125")], // 3.125 kg × 800 = Rs 2,500
    discount: null,
    customer: { customerPhone: "0300 1234567", service: "BYKEA", ...customer },
  });
  beforeAll(async () => {
    desk = { id: (await db.user.create({ data: { username: "desk", name: "Desk", role: "ORDER_TAKER", passwordHash: "x", branches: { create: [{ branchId: ids.lhr }] } } })).id, role: "ORDER_TAKER", branchIds: [ids.lhr] };
  });

  it("COD phone order: Rs 2,500 + fare 200 → rider collects Rs 2,700; unpaid; stock deducted once", async () => {
    const before = Number(await stock(ids.lhr, ids.fish));
    const key = randomUUID();
    const r = await createDeliveryOrder(desk, ids.lhr, delivery({ paymentMethod: "CASH", paymentStatus: "COLLECT", deliveryFare: "200" }, key));
    if (!r.ok) throw new Error(r.error);
    expect([r.order.grandTotal, r.order.deliveryFare, r.order.collectAmount]).toEqual(["2500.00", "200.00", "2700.00"]);
    const row = await db.deliveryOrder.findUniqueOrThrow({ where: { id: r.order.id } });
    expect(row).toMatchObject({ cashOnDelivery: true, paymentStatus: "COLLECT", paidAt: null, customerName: "", address: "" });
    expect(Number(await stock(ids.lhr, ids.fish))).toBeCloseTo(before - 3.125, 3);
    // Pressing Save & Print again (same order key) returns the same order — no second order, no second stock deduction
    const again = await createDeliveryOrder(desk, ids.lhr, delivery({ paymentMethod: "CASH", paymentStatus: "COLLECT", deliveryFare: "200" }, key));
    expect(again.ok && again.order.duplicate && again.order.id === r.order.id).toBe(true);
    expect(await db.deliveryOrder.count({ where: { idempotencyKey: key } })).toBe(1);
    expect(await db.stockMovement.count({ where: { deliveryOrderId: r.order.id } })).toBe(1);
    expect(Number(await stock(ids.lhr, ids.fish))).toBeCloseTo(before - 3.125, 3);
  });

  it("advance paid by bank transfer (WhatsApp order with map link): products already paid → rider collects the fare only, Rs 200", async () => {
    const r = await createDeliveryOrder(desk, ids.lhr, delivery({ customerName: "Ayesha", paymentMethod: "BANK_TRANSFER", paymentStatus: "PAID", deliveryFare: "200", locationUrl: "https://maps.app.goo.gl/AyeshaHome123", service: "INDRIVE" }));
    if (!r.ok) throw new Error(r.error);
    expect([r.order.grandTotal, r.order.collectAmount]).toEqual(["2500.00", "200.00"]);
    const row = await db.deliveryOrder.findUniqueOrThrow({ where: { id: r.order.id } });
    expect(row).toMatchObject({ cashOnDelivery: false, paymentMethod: "BANK_TRANSFER", paymentStatus: "PAID", locationUrl: "https://maps.app.goo.gl/AyeshaHome123", address: "" });
    expect(row.paidAt).not.toBeNull();
  });

  it("in-store order: the order taker bills it directly (no cashier login); retry does not bill twice", async () => {
    const before = Number(await stock(ids.lhr, ids.nug));
    const bill = { idempotencyKey: randomUUID(), lines: [line(ids.nug, "2")], discount: null, payments: [{ method: "EASYPAISA" as const, amount: "900" }] };
    const [a, b] = await Promise.all([checkout(desk, ids.lhr, bill), checkout(desk, ids.lhr, bill)]);
    expect(a.ok && b.ok).toBe(true);
    expect(await db.sale.count({ where: { idempotencyKey: bill.idempotencyKey } })).toBe(1);
    expect(await db.payment.count({ where: { sale: { idempotencyKey: bill.idempotencyKey } } })).toBe(1);
    expect(Number(await stock(ids.lhr, ids.nug))).toBe(before - 2);
  });
});
