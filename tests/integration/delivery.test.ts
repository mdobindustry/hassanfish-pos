import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { createDeliveryOrder, setPickupLocation, updateDeliveryOrder } from "@/features/delivery/service";
import type { Actor } from "@/lib/permissions";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const ids: Record<string, string> = {};
let cashier: Actor;
let manager: Actor;
let other: Actor;
let auditor: Actor;

beforeAll(async () => {
  await db.$executeRawUnsafe(`TRUNCATE "DeliveryOrder","DeliveryOrderItem","Sale","AuditLog","BranchPrice","ProductBarcode","ProductVariant","Product","Category","UserBranch","User","Branch","Setting" CASCADE`);
  ids.lhr = (await db.branch.create({ data: { code: "LHR", name: "Lahore", city: "Lahore" } })).id;
  ids.fsd = (await db.branch.create({ data: { code: "FSD", name: "Faisalabad", city: "Faisalabad" } })).id;
  const mk = async (username: string, role: "CASHIER" | "BRANCH_MANAGER" | "AUDITOR", branch: string) => (await db.user.create({ data: { username, name: username, role, passwordHash: "x", branches: { create: [{ branchId: branch }] } } })).id;
  cashier = { id: await mk("ali", "CASHIER", ids.lhr), role: "CASHIER", branchIds: [ids.lhr] };
  manager = { id: await mk("sana", "BRANCH_MANAGER", ids.lhr), role: "BRANCH_MANAGER", branchIds: [ids.lhr] };
  other = { id: await mk("bilal", "CASHIER", ids.fsd), role: "CASHIER", branchIds: [ids.fsd] };
  auditor = { id: await mk("audit", "AUDITOR", ids.lhr), role: "AUDITOR", branchIds: [ids.lhr] };
  ids.fish = (await db.product.create({ data: { code: "RAHU", name: "Rahu Fish", unit: "KG", price: "800", allowDecimal: true } })).id;
  ids.nug = (await db.product.create({ data: { code: "NUG", name: "Nuggets", unit: "PACKET", price: "450" } })).id;
});
afterAll(() => db.$disconnect());

const order = (over: Record<string, unknown> = {}, customer: Record<string, unknown> = {}) => ({
  idempotencyKey: randomUUID(),
  lines: [
    { productId: ids.fish, variantId: null, quantity: "1.5", openPrice: "1" },
    { productId: ids.nug, variantId: null, quantity: "2", openPrice: null },
  ],
  discount: null,
  customer: {
    customerName: "Ayesha Khan",
    customerPhone: "0300 1234567",
    receiverPhone: "",
    address: "House 12, Street 4, Shaukat Town, Lahore",
    locationUrl: "https://maps.app.goo.gl/AbCdEf123",
    service: "BYKEA",
    paymentMethod: "CASH",
    paymentStatus: "COLLECT",
    ...customer,
  },
  ...over,
});

describe("delivery orders", () => {
  it("saves customer, location, service, payment and items with server prices; numbered per branch", async () => {
    const r = await createDeliveryOrder(cashier, ids.lhr, order());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.order.orderNo).toBe("LHR-D00001");
    expect(r.order.grandTotal).toBe("2100.00"); // 1.5×800 + 2×450; the till's price is ignored
    const row = await db.deliveryOrder.findUniqueOrThrow({ where: { id: r.order.id }, include: { items: { orderBy: { sortOrder: "asc" } } } });
    expect(row).toMatchObject({ customerName: "Ayesha Khan", customerPhone: "0300 1234567", service: "BYKEA", paymentStatus: "COLLECT", status: "PENDING", locationUrl: "https://maps.app.goo.gl/AbCdEf123" });
    expect(row.items.map((i) => [i.name, i.quantity.toFixed(3), i.lineTotal.toFixed(2)])).toEqual([["Rahu Fish", "1.500", "1200.00"], ["Nuggets", "2.000", "900.00"]]);
    expect(await db.auditLog.count({ where: { action: "delivery.create", entityId: row.id } })).toBe(1);
  });

  it("the same key never creates a second order (double tap, concurrent retries)", async () => {
    const o = order();
    const rs = await Promise.all([createDeliveryOrder(cashier, ids.lhr, o), createDeliveryOrder(cashier, ids.lhr, o), createDeliveryOrder(cashier, ids.lhr, o)]);
    expect(new Set(rs.map((r) => (r.ok ? r.order.orderNo : r.error))).size).toBe(1);
    expect(await db.deliveryOrder.count({ where: { idempotencyKey: o.idempotencyKey } })).toBe(1);
  });

  it("validates customer details and location links", async () => {
    for (const bad of [{ customerPhone: "" }, { customerPhone: "abc" }, { locationUrl: "javascript:alert(1)" }, { locationUrl: "maps.google.com" }, { service: "OTHER" }, { riderPhone: "12" }]) {
      const r = await createDeliveryOrder(cashier, ids.lhr, order({}, bad));
      expect(r.ok, JSON.stringify(bad)).toBe(false);
    }
    const ok = await createDeliveryOrder(cashier, ids.lhr, order({}, { service: "OTHER", serviceOther: "Careem Box", locationUrl: "", receiverPhone: "+92 321 7654321" }));
    expect(ok.ok).toBe(true);
    // Name, address and map link are optional: a phone number is enough for a quick phone / WhatsApp order
    const quick = await createDeliveryOrder(cashier, ids.lhr, order({}, { customerName: "", address: "", locationUrl: "" }));
    expect(quick.ok).toBe(true);
    if (quick.ok) expect(await db.deliveryOrder.findUniqueOrThrow({ where: { id: quick.order.id } })).toMatchObject({ customerName: "", address: "", locationUrl: null, customerPhone: "0300 1234567" });
  });

  it("branch scope: another branch's cashier and auditors cannot create; discount rules apply", async () => {
    expect((await createDeliveryOrder(other, ids.lhr, order())).ok).toBe(false);
    expect((await createDeliveryOrder(auditor, ids.lhr, order())).ok).toBe(false);
    expect((await createDeliveryOrder(cashier, ids.lhr, order({ discount: { type: "AMOUNT", value: "100" } }))).ok).toBe(false);
    const m = await createDeliveryOrder(manager, ids.lhr, order({ discount: { type: "AMOUNT", value: "100" } }));
    expect(m.ok && m.order.grandTotal).toBe("2000.00");
    const changed = await createDeliveryOrder(cashier, ids.lhr, order({ expectedTotal: "1.00" }));
    expect(!changed.ok && changed.pricesChanged).toBe(true);
  });

  it("stores rider bike number and the shop pickup given at the counter", async () => {
    const r = await createDeliveryOrder(cashier, ids.lhr, order({}, { riderName: "Imran", riderPhone: "0333 1112223", riderVehicle: "lea-1234", pickupAddress: "Lahore, Ghazi Road", pickupLocationUrl: "https://maps.app.goo.gl/Shop1" }));
    if (!r.ok) throw new Error(r.error);
    const row = await db.deliveryOrder.findUniqueOrThrow({ where: { id: r.order.id } });
    expect(row).toMatchObject({ riderVehicle: "LEA-1234", pickupAddress: "Lahore, Ghazi Road", pickupLocationUrl: "https://maps.app.goo.gl/Shop1" });
    const bad = await createDeliveryOrder(cashier, ids.lhr, order({}, { pickupLocationUrl: "javascript:alert(1)" }));
    expect(!bad.ok && bad.fieldErrors?.pickupLocationUrl).toBeTruthy();
    const long = await createDeliveryOrder(cashier, ids.lhr, order({}, { riderVehicle: "X".repeat(30) }));
    expect(!long.ok && long.fieldErrors?.riderVehicle).toBeTruthy();
  });

  it("status, rider and payment updates; finished orders are locked; other branches refused", async () => {
    const r = await createDeliveryOrder(cashier, ids.lhr, order());
    if (!r.ok) throw new Error(r.error);
    expect((await updateDeliveryOrder(cashier, r.order.id, { riderName: "Imran", riderPhone: "0333 1112223", riderVehicle: " lea-1234 ", status: "DISPATCHED" })).ok).toBe(true);
    expect((await updateDeliveryOrder(other, r.order.id, { status: "DELIVERED" })).ok).toBe(false);
    expect((await updateDeliveryOrder(cashier, r.order.id, { status: "DELIVERED", paymentStatus: "PAID" })).ok).toBe(true);
    const row = await db.deliveryOrder.findUniqueOrThrow({ where: { id: r.order.id } });
    expect(row).toMatchObject({ status: "DELIVERED", paymentStatus: "PAID", riderName: "Imran", riderVehicle: "LEA-1234" });
    expect(row.dispatchedAt && row.deliveredAt && row.paidAt).toBeTruthy();
    expect((await updateDeliveryOrder(cashier, r.order.id, { status: "CANCELLED" })).ok).toBe(false);
  });

  it("pickup location: managers for their branch only; cashiers cannot; links validated", async () => {
    expect((await setPickupLocation(cashier, ids.lhr, "https://maps.app.goo.gl/shop")).ok).toBe(false);
    expect((await setPickupLocation(manager, ids.fsd, "https://maps.app.goo.gl/shop")).ok).toBe(false);
    expect((await setPickupLocation(manager, ids.lhr, "not a link")).ok).toBe(false);
    expect((await setPickupLocation(manager, ids.lhr, "https://maps.app.goo.gl/shop")).ok).toBe(true);
    expect((await db.branch.findUniqueOrThrow({ where: { id: ids.lhr } })).pickupLocationUrl).toBe("https://maps.app.goo.gl/shop");
  });

  it("delivery numbers are independent of receipt numbers and unique under load", async () => {
    const rs = await Promise.all(Array.from({ length: 10 }, () => createDeliveryOrder(cashier, ids.lhr, order())));
    expect(new Set(rs.map((r) => (r.ok ? r.order.orderNo : ""))).size).toBe(10);
    expect((await db.branch.findUniqueOrThrow({ where: { id: ids.lhr } })).receiptCounter).toBe(0);
  });
});

describe("delivery fare and who pays what", () => {
  it("cash on delivery: rider collects order + fare (2,100 + 200 = 2,300); method is forced to cash", async () => {
    const r = await createDeliveryOrder(cashier, ids.lhr, order({}, { paymentMethod: "BANK_TRANSFER", paymentStatus: "COLLECT", deliveryFare: "200" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect([r.order.grandTotal, r.order.deliveryFare, r.order.collectAmount]).toEqual(["2100.00", "200.00", "2300.00"]);
    const row = await db.deliveryOrder.findUniqueOrThrow({ where: { id: r.order.id } });
    expect(row).toMatchObject({ cashOnDelivery: true, paymentMethod: "CASH", paymentStatus: "COLLECT", paidAt: null });
  });

  it.each(["BANK_TRANSFER", "EASYPAISA", "JAZZCASH"])("paid in advance by %s: rider collects the fare only, products are not charged again", async (method) => {
    const r = await createDeliveryOrder(cashier, ids.lhr, order({}, { paymentMethod: method, paymentStatus: "PAID", deliveryFare: "200" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.order.collectAmount).toBe("200.00");
    const row = await db.deliveryOrder.findUniqueOrThrow({ where: { id: r.order.id } });
    expect(row).toMatchObject({ cashOnDelivery: false, paymentMethod: method, paymentStatus: "PAID" });
    expect(row.paidAt).not.toBeNull();
    // cannot be switched to "rider collects" afterwards (that would charge the products twice)
    const u = await updateDeliveryOrder(manager, r.order.id, { paymentStatus: "COLLECT" });
    expect(u.ok).toBe(false);
  });

  it("fare defaults to 0, rejects bad values; COD can be marked cash received without changing the amount collected", async () => {
    const bad = await createDeliveryOrder(cashier, ids.lhr, order({}, { deliveryFare: "-5" }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.fieldErrors?.deliveryFare).toBeTruthy();
    const r = await createDeliveryOrder(cashier, ids.lhr, order());
    if (!r.ok) throw new Error(r.error);
    expect([r.order.deliveryFare, r.order.collectAmount]).toEqual(["0.00", "2100.00"]);
    expect((await updateDeliveryOrder(cashier, r.order.id, { status: "DELIVERED", paymentStatus: "PAID" })).ok).toBe(true);
    const row = await db.deliveryOrder.findUniqueOrThrow({ where: { id: r.order.id } });
    expect([row.paymentStatus, row.collectAmount.toFixed(2)]).toEqual(["PAID", "2100.00"]);
    expect((await updateDeliveryOrder(cashier, r.order.id, { paymentStatus: "UNPAID" })).ok).toBe(false);
  });
});

describe("delivery orders taken offline", () => {
  it("synced later: keeps the time it was taken, gets a normal number, retries never duplicate", async () => {
    const at = new Date(Date.now() - 2 * 3600_000);
    const o = order({ expectedTotal: "2100.00" });
    const [a, b] = await Promise.all([createDeliveryOrder(cashier, ids.lhr, o, { offlineAt: at }), createDeliveryOrder(cashier, ids.lhr, o, { offlineAt: at })]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok) return;
    expect(a.order.orderNo).toMatch(/^LHR-D\d{5}$/);
    const row = await db.deliveryOrder.findUniqueOrThrow({ where: { id: a.order.id } });
    expect(row.createdAt.getTime()).toBe(at.getTime());
    expect(await db.deliveryOrder.count({ where: { idempotencyKey: o.idempotencyKey } })).toBe(1);
  });

  it("if prices changed meanwhile it is refused (nothing saved) until sent without the old total", async () => {
    const o = order({ expectedTotal: "1999.00" });
    const r = await createDeliveryOrder(cashier, ids.lhr, o, { offlineAt: new Date() });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.pricesChanged).toBe(true);
    expect(await db.deliveryOrder.count({ where: { idempotencyKey: o.idempotencyKey } })).toBe(0);
    const again: Record<string, unknown> = { ...o };
    delete again.expectedTotal;
    expect((await createDeliveryOrder(cashier, ids.lhr, again, { offlineAt: new Date() })).ok).toBe(true);
  });
});
