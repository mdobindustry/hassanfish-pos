import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { checkout } from "@/features/billing/checkout";
import { adjustRaw, cancelIssue, editPurchase, issueRaw, recordPurchase, returnPurchase, voidPurchase } from "@/features/purchases/service";
import { listPurchases, rawItemSummaries } from "@/features/purchases/queries";
import { accountDeleteBlockers, createAccountOrder, deleteAccount, listAccounts, saveAccount, setAccountStatus } from "@/features/accounts/service";
import { userHistory } from "@/features/users/history";
import type { Actor } from "@/lib/permissions";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const ids: Record<string, string> = {};
let admin: Actor, manager: Actor, cashier: Actor;

beforeAll(async () => {
  await db.$executeRawUnsafe(
    `TRUNCATE "RawMovement","RawIssue","BulkPurchase","RawItem","AccountPayment","AccountOrderItem","AccountOrder","BusinessAccount","OrderTicket","StockMovement","StockTransfer","BranchStock","DeliveryOrder","DeliveryOrderItem","Refund","Sale","SaleItem","Payment","AuditLog","BranchPrice","ProductBarcode","ProductVariant","Product","Category","UserBranch","User","Branch","Setting" CASCADE`,
  );
  ids.lhr = (await db.branch.create({ data: { code: "LHR", name: "Lahore", city: "Lahore" } })).id;
  ids.fsd = (await db.branch.create({ data: { code: "FSD", name: "Faisalabad", city: "Faisalabad" } })).id;
  const mk = async (username: string, role: "SUPER_ADMIN" | "CASHIER" | "BRANCH_MANAGER", branch?: string) =>
    (await db.user.create({ data: { username, name: username, role, passwordHash: "x", ...(branch && { branches: { create: [{ branchId: branch }] } }) } })).id;
  admin = { id: await mk("owner", "SUPER_ADMIN"), role: "SUPER_ADMIN", branchIds: [] };
  manager = { id: await mk("sana", "BRANCH_MANAGER", ids.lhr), role: "BRANCH_MANAGER", branchIds: [ids.lhr] };
  cashier = { id: await mk("ali", "CASHIER", ids.lhr), role: "CASHIER", branchIds: [ids.lhr] };
  ids.rahu = (await db.product.create({ data: { code: "RAHU", name: "Rahu Fish (cleaned)", unit: "KG", price: "900", allowDecimal: true } })).id;
});
afterAll(() => db.$disconnect());

const raw = async (id: string) => (await db.rawItem.findUniqueOrThrow({ where: { id } })).quantity.toString();
const branchStock = async (branchId: string, productId: string) => (await db.branchStock.findUnique({ where: { branchId_productId_variantKey: { branchId, productId, variantKey: "" } } }))?.quantity.toString();
const purchase = (over: Record<string, unknown> = {}) => ({ idempotencyKey: randomUUID(), itemName: "Rahu (whole)", supplier: "Lahore Fish Mandi", quantity: "30", unit: "MANN", rate: "8000", expenses: "2000", purchasedAt: "2026-12-05T08:30", ...over });

describe("bulk purchase & raw stock", () => {
  it("30 Mann × Rs 8,000 + Rs 2,000 expenses = Rs 242,000; 1,200 kg added to raw stock; retries save once", async () => {
    const input = purchase();
    const [a, b] = await Promise.all([recordPurchase(admin, input), recordPurchase(admin, input)]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok) throw new Error(a.error);
    const p = await db.bulkPurchase.findUniqueOrThrow({ where: { id: a.id } });
    expect(p.subtotal.toFixed(2)).toBe("240000.00");
    expect(p.grandTotal.toFixed(2)).toBe("242000.00");
    expect(p.baseQuantity.toString()).toBe("1200");
    expect(a.number).toMatch(/^BP-\d{6}$/);
    ids.p1 = a.id;
    ids.item = p.itemId;
    expect(await raw(ids.item)).toBe("1200");
    expect(await db.bulkPurchase.count()).toBe(1);
    expect(await db.rawMovement.count({ where: { purchaseId: a.id } })).toBe(1);
  });

  it("only the admin records purchases; bad input is refused; a near-identical purchase asks for confirmation", async () => {
    expect((await recordPurchase(manager, purchase())).ok).toBe(false);
    expect((await recordPurchase(admin, purchase({ quantity: "-3" }))).ok).toBe(false);
    expect((await recordPurchase(admin, purchase({ unit: "PCS" }))).ok).toBe(false); // weighed item, cannot buy in pieces
    expect((await recordPurchase(admin, purchase({ purchasedAt: "2099-01-01T10:00" }))).ok).toBe(false);
    const dup = await recordPurchase(admin, purchase());
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.duplicateOf).toBe(ids.p1);
    expect(await raw(ids.item)).toBe("1200");
  });

  it("issue 5 of 30 Mann to a branch as ready stock: 25 Mann remain, branch gets the actual output (180 kg)", async () => {
    const input = { idempotencyKey: randomUUID(), itemId: ids.item, quantity: "5", unit: "MANN", destination: "BRANCH", branchId: ids.lhr, product: `${ids.rahu}|`, outputQuantity: "180", issuedAt: "2026-12-05T10:00", notes: "Cleaned by Akram" };
    const [a, b] = await Promise.all([issueRaw(admin, input), issueRaw(admin, input)]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok) throw new Error(a.error);
    ids.issue = a.id;
    expect(await raw(ids.item)).toBe("1000"); // 25 Mann
    expect(await branchStock(ids.lhr, ids.rahu)).toBe("180");
    expect(await branchStock(ids.fsd, ids.rahu)).toBeUndefined();
    expect(await db.rawIssue.count()).toBe(1);
    const mv = await db.stockMovement.findFirstOrThrow({ where: { rawIssueId: a.id } });
    expect(mv.type).toBe("RAW_ISSUE");
    const [s] = await rawItemSummaries({ itemId: ids.item });
    expect(s.issued).toBe("200.000");
    expect(s.available).toBe("1000");
    expect(s.averageRate).toBe("8066.67"); // 242,000 / 30 Mann
  });

  it("ready stock made from raw stock can be sold at the branch", async () => {
    const r = await checkout(cashier, ids.lhr, { idempotencyKey: randomUUID(), lines: [{ productId: ids.rahu, variantId: null, quantity: "10", openPrice: null }], discount: null, payments: [{ method: "CASH", amount: "9000" }] });
    expect(r.ok).toBe(true);
    expect(await branchStock(ids.lhr, ids.rahu)).toBe("170");
  });

  it("cannot issue more raw stock than is left; processing-only issues need no product", async () => {
    const r = await issueRaw(admin, { idempotencyKey: randomUUID(), itemId: ids.item, quantity: "26", unit: "MANN", destination: "PROCESSING" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Not enough/);
    expect(await raw(ids.item)).toBe("1000");
    const ok = await issueRaw(admin, { idempotencyKey: randomUUID(), itemId: ids.item, quantity: "100", unit: "KG", destination: "PROCESSING" });
    expect(ok.ok).toBe(true);
    expect(await raw(ids.item)).toBe("900");
    if (ok.ok) ids.issue2 = ok.id;
  });

  it("cancelling an issue puts raw stock back and takes the ready stock off the branch, once", async () => {
    const a = await cancelIssue(admin, ids.issue, "Wrong item");
    expect(a.ok).toBe(true);
    expect((await cancelIssue(admin, ids.issue, "Again")).ok).toBe(false);
    expect(await raw(ids.item)).toBe("1100");
    expect(await branchStock(ids.lhr, ids.rahu)).toBe("-10"); // 10 kg had been sold already
    expect(await db.rawIssue.count()).toBe(2); // kept on record
  });

  it("correcting a purchase moves raw stock by the difference and keeps old/new values; a stale edit is refused", async () => {
    const p = await db.bulkPurchase.findUniqueOrThrow({ where: { id: ids.p1 } });
    const edit = { editCount: p.editCount, purchasedAt: "2026-12-05T08:30", supplier: "Lahore Fish Mandi", quantity: "32", unit: "MANN", rate: "8000", expenses: "2500", notes: "", reason: "Weighed again" };
    expect((await editPurchase(admin, ids.p1, edit)).ok).toBe(true);
    expect(await raw(ids.item)).toBe("1180"); // +2 Mann = +80 kg
    const after = await db.bulkPurchase.findUniqueOrThrow({ where: { id: ids.p1 } });
    expect(after.grandTotal.toFixed(2)).toBe("258500.00");
    expect((await editPurchase(admin, ids.p1, { ...edit, quantity: "31" })).ok).toBe(false); // stale editCount
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: ids.p1, action: "purchase.edit" } });
    expect((log.metadata as { from: { quantity: string } }).from.quantity).toBe("30");
  });

  it("returns to the supplier lower raw stock and net cost; cannot return more than bought", async () => {
    const p = await db.bulkPurchase.findUniqueOrThrow({ where: { id: ids.p1 } });
    expect((await returnPurchase(admin, ids.p1, { editCount: p.editCount, quantity: "40", amount: "0", reason: "Too much" })).ok).toBe(false);
    expect((await returnPurchase(admin, ids.p1, { editCount: p.editCount, quantity: "1", amount: "8000", reason: "Bad quality" })).ok).toBe(true);
    expect(await raw(ids.item)).toBe("1140");
    const list = await listPurchases({ page: 1 });
    expect(list.totals.net).toBe("250500.00");
  });

  it("a purchase whose stock was already used cannot be cancelled; corrections (wastage) are recorded", async () => {
    expect((await adjustRaw(admin, ids.item, { direction: "remove", quantity: "40", unit: "KG", reason: "Spoiled" })).ok).toBe(true);
    expect(await raw(ids.item)).toBe("1100");
    // 31 Mann (1,240 kg) left on the purchase but only 1,100 kg in stock (100 kg issued + 40 kg spoiled).
    const v = await voidPurchase(admin, ids.p1, "Entered twice");
    expect(v.ok).toBe(false);
    expect(await raw(ids.item)).toBe("1100");
    // A fresh purchase entered by mistake can be cancelled; it stays on record.
    const extra = await recordPurchase(admin, purchase({ quantity: "2", rate: "7000", supplier: "Other" }));
    if (!extra.ok) throw new Error(extra.error);
    expect(await raw(ids.item)).toBe("1180");
    expect((await voidPurchase(admin, extra.id, "Entered by mistake")).ok).toBe(true);
    expect(await raw(ids.item)).toBe("1100");
    expect((await db.bulkPurchase.findUniqueOrThrow({ where: { id: extra.id } })).voidedAt).not.toBeNull();
    // Movement history balances: the sum of movements equals the stock.
    const sum = await db.rawMovement.aggregate({ where: { itemId: ids.item }, _sum: { quantity: true } });
    expect(sum._sum.quantity?.toString()).toBe("1100");
  });
});

describe("users & accounts: history is never deleted", () => {
  it("user history counts sales, purchases and logs (so such users are deactivated, not erased)", async () => {
    const h = await userHistory(admin.id);
    expect(h.purchases).toBeGreaterThan(0);
    expect(h.total).toBeGreaterThan(0);
    expect((await userHistory(cashier.id)).sales).toBe(1);
    const fresh = await db.user.create({ data: { username: "newbie", name: "New", role: "CASHIER", passwordHash: "x" } });
    expect((await userHistory(fresh.id)).total).toBe(0);
  });

  it("accounts: deactivate, archive, restore; delete only when there is no history; warns about the balance", async () => {
    const base = { kind: "HOTEL", contactName: "", phone: "0300-1234567", whatsapp: "", address: "", location: "", mapsUrl: "", openedOn: "2026-11-01", openingBalance: "0", branchId: ids.lhr, isActive: true, notes: "" };
    const a = await saveAccount(admin, { ...base, name: "Pearl Hotel" });
    const b = await saveAccount(admin, { ...base, name: "Empty Cafe" });
    if (!a.ok || !b.ok) throw new Error("save failed");
    await createAccountOrder(admin, { idempotencyKey: randomUUID(), accountId: a.id, branchId: ids.lhr, orderDate: "2026-12-01", fulfil: true, items: [{ productId: ids.rahu, variantId: null, quantity: "2", unitPrice: "900" }], extraCharges: "0", extraNote: "", notes: "", payment: null });
    const blockers = await accountDeleteBlockers(a.id);
    expect(blockers.orders).toBe(1);
    expect(blockers.balance).toBe("1800.00");
    expect((await deleteAccount(admin, a.id)).ok).toBe(false);
    expect((await deleteAccount(manager, b.id)).ok).toBe(false);
    expect((await setAccountStatus(admin, a.id, "inactive")).ok).toBe(true);
    const arch = await setAccountStatus(admin, a.id, "archived");
    expect(arch.ok && arch.balance).toBe("1800.00");
    expect((await listAccounts({ status: "current" })).some((x: { id: string }) => x.id === a.id)).toBe(false);
    expect((await listAccounts({ status: "archived" })).some((x: { id: string }) => x.id === a.id)).toBe(true);
    expect(await db.accountOrder.count({ where: { accountId: a.id } })).toBe(1); // history kept
    expect((await setAccountStatus(admin, a.id, "active")).ok).toBe(true);
    expect((await db.businessAccount.findUniqueOrThrow({ where: { id: a.id } })).archivedAt).toBeNull();
    expect((await deleteAccount(admin, b.id)).ok).toBe(true);
    expect(await db.businessAccount.findUnique({ where: { id: b.id } })).toBeNull();
  });
});
