import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { writeAudit } from "@/lib/audit";
import { d, money } from "@/lib/calculations/money";
import { validQuantity } from "@/features/billing/calc";
import { applyMovements, type MoveLine } from "@/features/inventory/ledger";
import { NEW_PAYMENT_METHODS } from "@/lib/payment-methods";
import { ACCOUNT_KINDS, dayToDate, isDay, todayPkt, addDays, dateToDay } from "./format";
import type { LedgerOrder, LedgerPayment } from "./ledger-calc";

type Tx = Prisma.TransactionClient;
export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; fieldErrors?: Record<string, string> };

const opt = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
const phone = z
  .string()
  .trim()
  .max(30)
  .refine((v) => v === "" || /^[+\d][\d\s-]{6,24}$/.test(v), "Enter a valid phone number")
  .transform((v) => v || null);
const amount = (label: string, allowZero = false) =>
  z
    .string()
    .trim()
    .refine((v) => /^\d{1,9}(\.\d{1,2})?$/.test(v) && (allowZero || Number(v) > 0), `Enter ${label} like 1500 or 1499.50`);
const day = z.string().refine(isDay, "Choose a date");

function issuesToFields(error: z.ZodError) {
  const out: Record<string, string> = {};
  for (const i of error.issues) out[i.path.map(String).join(".") || "_"] ??= i.message;
  return out;
}
const notFuture = (s: string) => s <= addDays(todayPkt(), 1);

/* ───────────────────────────── Accounts ───────────────────────────── */

export const accountSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Enter the hotel / restaurant name").max(120),
  kind: z.enum(ACCOUNT_KINDS),
  contactName: opt(80),
  phone,
  whatsapp: phone,
  address: opt(250),
  location: opt(120),
  mapsUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || /^https:\/\/\S+$/i.test(v), "Paste a link starting with https://")
    .transform((v) => v || null),
  openedOn: day,
  openingBalance: z
    .string()
    .trim()
    .refine((v) => /^-?\d{1,9}(\.\d{1,2})?$/.test(v), "Enter an amount like 0, 25000 or -5000 (advance)"),
  branchId: z.string().trim().transform((v) => v || null),
  isActive: z.boolean(),
  notes: opt(1000),
});

export async function saveAccount(actor: Actor, input: unknown): Promise<Result<{ id: string; created: boolean }>> {
  if (!can(actor, "accounts.manage")) return { ok: false, error: "You are not allowed to add or edit accounts." };
  const parsed = accountSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: issuesToFields(parsed.error) };
  const v = parsed.data;
  if (v.branchId && !(await db.branch.findUnique({ where: { id: v.branchId }, select: { id: true } }))) return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: { branchId: "Choose a branch" } };
  const clash = await db.businessAccount.findFirst({ where: { name: { equals: v.name, mode: "insensitive" }, NOT: v.id ? { id: v.id } : undefined }, select: { id: true } });
  if (clash) return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: { name: "An account with this name already exists" } };
  const data = {
    name: v.name,
    kind: v.kind,
    contactName: v.contactName,
    phone: v.phone,
    whatsapp: v.whatsapp,
    address: v.address,
    location: v.location,
    mapsUrl: v.mapsUrl,
    openedOn: dayToDate(v.openedOn),
    openingBalance: money(v.openingBalance).toFixed(2),
    branchId: v.branchId,
    isActive: v.isActive,
    // Turning an archived account back on un-archives it.
    ...(v.isActive && { archivedAt: null }),
    notes: v.notes,
  };
  if (v.id) {
    const before = await db.businessAccount.findUnique({ where: { id: v.id } });
    if (!before) return { ok: false, error: "Account not found." };
    await db.$transaction(async (tx) => {
      await tx.businessAccount.update({ where: { id: v.id }, data });
      await writeAudit(
        {
          actorId: actor.id,
          action: "account.update",
          entityType: "BusinessAccount",
          entityId: v.id,
          metadata: { name: v.name, active: v.isActive, ...(before.openingBalance.toFixed(2) !== data.openingBalance && { openingBalance: { from: before.openingBalance.toFixed(2), to: data.openingBalance } }) },
        },
        tx,
      );
    });
    return { ok: true, id: v.id, created: false };
  }
  const row = await db.$transaction(async (tx) => {
    const a = await tx.businessAccount.create({ data: { ...data, createdById: actor.id } });
    await writeAudit({ actorId: actor.id, action: "account.create", entityType: "BusinessAccount", entityId: a.id, metadata: { name: v.name, openingBalance: data.openingBalance } }, tx);
    return a;
  });
  return { ok: true, id: row.id, created: true };
}

/* ───────────────────────────── Orders ───────────────────────────── */

const itemSchema = z.object({
  productId: z.string().min(1),
  variantId: z.string().nullable().optional(),
  quantity: z.string().trim(),
  unitPrice: amount("the price"),
});

export const orderSchema = z.object({
  idempotencyKey: z.string().uuid(),
  accountId: z.string().min(1),
  branchId: z.string().min(1, "Choose the branch that supplies this order"),
  orderDate: day.refine(notFuture, "The date cannot be in the future"),
  fulfil: z.boolean(),
  items: z.array(itemSchema).min(1, "Add at least one item").max(100),
  extraCharges: amount("charges", true),
  extraNote: opt(120),
  notes: opt(500),
  payment: z
    .object({ amount: amount("the amount"), method: z.enum(NEW_PAYMENT_METHODS), reference: opt(80) })
    .nullable()
    .optional(),
});
export type OrderInput = z.input<typeof orderSchema>;

export const editOrderSchema = z.object({
  orderId: z.string().min(1),
  editCount: z.number().int().min(0),
  orderDate: day.refine(notFuture, "The date cannot be in the future"),
  items: z.array(itemSchema).min(1, "Add at least one item").max(100),
  extraCharges: amount("charges", true),
  extraNote: opt(120),
  notes: opt(500),
  reason: z.string().trim().min(3, "Say why the order is being changed").max(300),
});

type PricedItem = { productId: string; variantId: string | null; productName: string; categoryName: string | null; unit: MoveLine["unit"]; unitLabel: string | null; quantity: string; unitPrice: string; lineTotal: string; sortOrder: number };

/** Validates items against the catalogue. Prices are the agreed account prices typed by staff (checked, not replaced). */
async function priceItems(items: z.infer<typeof itemSchema>[], allowInactive: Set<string>): Promise<{ ok: true; items: PricedItem[]; subtotal: Prisma.Decimal } | { ok: false; error: string }> {
  const ids = [...new Set(items.map((i) => i.productId))];
  const products = await db.product.findMany({ where: { id: { in: ids } }, include: { variants: true, category: { select: { name: true } } } });
  const out: PricedItem[] = [];
  let subtotal = d(0);
  for (const [n, i] of items.entries()) {
    const p = products.find((x) => x.id === i.productId);
    const key = `${i.productId}|${i.variantId ?? ""}`;
    if (!p) return { ok: false, error: "An item on the order no longer exists. Remove it and try again." };
    const usable = p.isActive && !p.archivedAt;
    if (!usable && !allowInactive.has(key)) return { ok: false, error: `“${p.name}” is not on sale any more.` };
    const v = i.variantId ? p.variants.find((x) => x.id === i.variantId) : null;
    if (i.variantId && !v) return { ok: false, error: `“${p.name}”: that option no longer exists.` };
    if (!i.variantId && p.variants.some((x) => x.isActive) && !allowInactive.has(key)) return { ok: false, error: `“${p.name}”: choose an option.` };
    const q = validQuantity(i.quantity, p.allowDecimal);
    if (!q) return { ok: false, error: `“${p.name}”: invalid quantity ${i.quantity}.` };
    const price = money(i.unitPrice);
    const line = money(d(q).times(price));
    subtotal = subtotal.plus(line);
    out.push({
      productId: p.id,
      variantId: v?.id ?? null,
      productName: v ? `${p.name} — ${v.name}` : p.name,
      categoryName: p.category?.name ?? null,
      unit: p.unit,
      unitLabel: p.unit === "CUSTOM" ? p.unitLabel : null,
      quantity: q,
      unitPrice: price.toFixed(2),
      lineTotal: line.toFixed(2),
      sortOrder: n,
    });
  }
  return { ok: true, items: out, subtotal: new Prisma.Decimal(subtotal.toFixed(2)) };
}

const moves = (items: { productId: string; variantId: string | null; productName: string; unit: MoveLine["unit"]; unitLabel: string | null; quantity: { toString(): string } | string }[], sign: 1 | -1): MoveLine[] =>
  items.map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: d(String(i.quantity)).times(sign), name: i.productName, unit: i.unit, unitLabel: i.unitLabel }));

export async function createAccountOrder(actor: Actor, input: unknown): Promise<Result<{ id: string; duplicate?: boolean }>> {
  const parsed = orderSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid order.", fieldErrors: issuesToFields(parsed.error) };
  const o = parsed.data;
  if (!can(actor, "accounts.order", { branchId: o.branchId })) return { ok: false, error: "You cannot record account orders for this branch." };
  if (o.payment && !can(actor, "accounts.payment")) return { ok: false, error: "You are not allowed to receive account payments." };

  const existing = await db.accountOrder.findUnique({ where: { idempotencyKey: o.idempotencyKey } });
  if (existing) {
    if (existing.createdById !== actor.id || existing.accountId !== o.accountId) return { ok: false, error: "This order reference is already used. Reload the page and try again." };
    return { ok: true, id: existing.id, duplicate: true };
  }
  const [account, branch] = await Promise.all([
    db.businessAccount.findUnique({ where: { id: o.accountId }, select: { id: true, isActive: true, name: true } }),
    db.branch.findUnique({ where: { id: o.branchId }, select: { id: true, isActive: true } }),
  ]);
  if (!account) return { ok: false, error: "Account not found." };
  if (!account.isActive) return { ok: false, error: "This account is inactive. Activate it before adding orders." };
  if (!branch?.isActive) return { ok: false, error: "Choose an active branch." };

  const priced = await priceItems(o.items, new Set());
  if (!priced.ok) return priced;
  const extra = money(o.extraCharges);
  const total = money(d(priced.subtotal.toString()).plus(extra));
  const now = new Date();
  try {
    const id = await db.$transaction(async (tx) => {
      const row = await tx.accountOrder.create({
        data: {
          idempotencyKey: o.idempotencyKey,
          accountId: o.accountId,
          branchId: o.branchId,
          orderDate: dayToDate(o.orderDate),
          status: o.fulfil ? "FULFILLED" : "PENDING",
          subtotal: priced.subtotal.toFixed(2),
          extraCharges: extra.toFixed(2),
          extraNote: o.extraNote,
          total: total.toFixed(2),
          notes: o.notes,
          createdById: actor.id,
          ...(o.fulfil && { fulfilledAt: now, fulfilledById: actor.id }),
          items: { create: priced.items },
        },
      });
      if (o.fulfil) await applyMovements(tx, { branchId: o.branchId, actorId: actor.id, type: "ACCOUNT_ORDER", accountOrderId: row.id, revision: 0 }, moves(priced.items, -1));
      if (o.payment) {
        await tx.accountPayment.create({
          data: {
            idempotencyKey: `${o.idempotencyKey}:pay`,
            accountId: o.accountId,
            orderId: row.id,
            amount: money(o.payment.amount).toFixed(2),
            method: o.payment.method,
            paidOn: dayToDate(o.orderDate),
            reference: o.payment.reference,
            receivedById: actor.id,
          },
        });
      }
      await writeAudit(
        { actorId: actor.id, action: "account.order.create", entityType: "AccountOrder", entityId: row.id, branchId: o.branchId, metadata: { account: account.name, total: total.toFixed(2), delivered: o.fulfil, paid: o.payment?.amount ?? null } },
        tx,
      );
      return row.id;
    });
    return { ok: true, id };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const again = await db.accountOrder.findUnique({ where: { idempotencyKey: o.idempotencyKey } });
      if (again) return { ok: true, id: again.id, duplicate: true };
    }
    throw e;
  }
}

/** May this user change or cancel orders of this branch? */
const canChange = (actor: Actor, branchId: string) => can(actor, "accounts.manage") || can(actor, "accounts.order", { branchId });

/** Marks a pending order delivered and takes the stock from its branch (exactly once). */
export async function fulfilOrder(actor: Actor, orderId: string): Promise<Result> {
  const order = await db.accountOrder.findUnique({ where: { id: orderId }, include: { items: true } });
  if (!order) return { ok: false, error: "Order not found." };
  if (!can(actor, "accounts.order", { branchId: order.branchId })) return { ok: false, error: "You cannot deliver orders of this branch." };
  if (order.status !== "PENDING") return { ok: false, error: order.status === "FULFILLED" ? "This order is already delivered." : "This order was cancelled." };
  const done = await db.$transaction(async (tx) => {
    const claimed = await tx.accountOrder.updateMany({ where: { id: orderId, status: "PENDING", editCount: order.editCount }, data: { status: "FULFILLED", fulfilledAt: new Date(), fulfilledById: actor.id } });
    if (claimed.count === 0) return false;
    await applyMovements(tx, { branchId: order.branchId, actorId: actor.id, type: "ACCOUNT_ORDER", accountOrderId: orderId, revision: 0 }, moves(order.items, -1));
    await writeAudit({ actorId: actor.id, action: "account.order.fulfil", entityType: "AccountOrder", entityId: orderId, branchId: order.branchId, metadata: { total: order.total.toFixed(2) } }, tx);
    return true;
  });
  return done ? { ok: true } : { ok: false, error: "The order was changed by someone else. Reload and try again." };
}

/** Cancels an order; if it was delivered, its stock goes back to the branch. Linked payments stay on the account. */
export async function cancelOrder(actor: Actor, orderId: string, reason: string): Promise<Result> {
  const why = reason.trim();
  if (why.length < 3) return { ok: false, error: "Say why the order is cancelled.", fieldErrors: { reason: "Say why the order is cancelled" } };
  const order = await db.accountOrder.findUnique({ where: { id: orderId }, include: { items: true } });
  if (!order) return { ok: false, error: "Order not found." };
  if (!canChange(actor, order.branchId)) return { ok: false, error: "You cannot cancel orders of this branch." };
  if (order.status === "CANCELLED") return { ok: false, error: "This order is already cancelled." };
  const done = await db.$transaction(async (tx) => {
    const claimed = await tx.accountOrder.updateMany({ where: { id: orderId, status: order.status, editCount: order.editCount }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: actor.id, cancelReason: why.slice(0, 300) } });
    if (claimed.count === 0) return false;
    if (order.status === "FULFILLED") await applyMovements(tx, { branchId: order.branchId, actorId: actor.id, type: "ACCOUNT_ORDER_CANCEL", accountOrderId: orderId, revision: 0, reason: why }, moves(order.items, 1));
    await writeAudit({ actorId: actor.id, action: "account.order.cancel", entityType: "AccountOrder", entityId: orderId, branchId: order.branchId, metadata: { total: order.total.toFixed(2), wasDelivered: order.status === "FULFILLED", reason: why } }, tx);
    return true;
  });
  return done ? { ok: true } : { ok: false, error: "The order was changed by someone else. Reload and try again." };
}

/**
 * Corrects a pending or delivered order. For a delivered order only the difference in quantity moves
 * stock (one ACCOUNT_ORDER_EDIT movement per item and edit), so nothing is ever deducted twice.
 */
export async function editOrder(actor: Actor, input: unknown): Promise<Result> {
  const parsed = editOrderSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid order.", fieldErrors: issuesToFields(parsed.error) };
  const e = parsed.data;
  const order = await db.accountOrder.findUnique({ where: { id: e.orderId }, include: { items: true } });
  if (!order) return { ok: false, error: "Order not found." };
  if (!canChange(actor, order.branchId)) return { ok: false, error: "You cannot change orders of this branch." };
  if (order.status === "CANCELLED") return { ok: false, error: "A cancelled order cannot be changed." };
  if (order.editCount !== e.editCount) return { ok: false, error: "Someone else changed this order. Reload to see the latest version." };
  const keep = new Set(order.items.map((i) => `${i.productId}|${i.variantId ?? ""}`));
  const priced = await priceItems(e.items, keep);
  if (!priced.ok) return priced;
  const extra = money(e.extraCharges);
  const total = money(d(priced.subtotal.toString()).plus(extra));
  const rev = order.editCount + 1;

  // Stock difference per item: old quantity − new quantity (positive = goes back to the branch).
  const delta = new Map<string, MoveLine>();
  const add = (i: { productId: string; variantId: string | null; productName: string; unit: MoveLine["unit"]; unitLabel: string | null }, q: { toString(): string } | string) => {
    const k = `${i.productId}|${i.variantId ?? ""}`;
    const prev = delta.get(k);
    if (prev) prev.quantity = d(prev.quantity).plus(d(String(q)));
    else delta.set(k, { productId: i.productId, variantId: i.variantId, quantity: d(String(q)), name: i.productName, unit: i.unit, unitLabel: i.unitLabel });
  };
  for (const i of order.items) add(i, i.quantity.toString());
  for (const i of priced.items) add(i, d(i.quantity).negated().toFixed(3));
  const changes = [...delta.values()].filter((m) => !d(m.quantity).isZero());

  const done = await db.$transaction(async (tx: Tx) => {
    const claimed = await tx.accountOrder.updateMany({
      where: { id: order.id, editCount: order.editCount, status: order.status },
      data: { editCount: rev, orderDate: dayToDate(e.orderDate), subtotal: priced.subtotal.toFixed(2), extraCharges: extra.toFixed(2), extraNote: e.extraNote, total: total.toFixed(2), notes: e.notes },
    });
    if (claimed.count === 0) return false;
    await tx.accountOrderItem.deleteMany({ where: { orderId: order.id } });
    await tx.accountOrderItem.createMany({ data: priced.items.map((i) => ({ ...i, orderId: order.id })) });
    if (order.status === "FULFILLED" && changes.length) await applyMovements(tx, { branchId: order.branchId, actorId: actor.id, type: "ACCOUNT_ORDER_EDIT", accountOrderId: order.id, revision: rev, reason: e.reason }, changes);
    await writeAudit(
      {
        actorId: actor.id,
        action: "account.order.edit",
        entityType: "AccountOrder",
        entityId: order.id,
        branchId: order.branchId,
        metadata: { reason: e.reason, total: { from: order.total.toFixed(2), to: total.toFixed(2) }, date: { from: dateToDay(order.orderDate), to: e.orderDate }, stockChanges: changes.length, revision: rev },
      },
      tx,
    );
    return true;
  });
  return done ? { ok: true } : { ok: false, error: "Someone else changed this order. Reload to see the latest version." };
}

/* ───────────────────────────── Payments ───────────────────────────── */

export const paymentSchema = z.object({
  idempotencyKey: z.string().uuid(),
  accountId: z.string().min(1),
  orderId: z.string().trim().transform((v) => v || null),
  amount: amount("the amount"),
  method: z.enum(NEW_PAYMENT_METHODS),
  paidOn: day.refine(notFuture, "The date cannot be in the future"),
  reference: opt(80),
  notes: opt(300),
});

export async function recordPayment(actor: Actor, input: unknown): Promise<Result<{ id: string; duplicate?: boolean }>> {
  if (!can(actor, "accounts.payment")) return { ok: false, error: "You are not allowed to receive account payments." };
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: issuesToFields(parsed.error) };
  const p = parsed.data;
  const existing = await db.accountPayment.findUnique({ where: { idempotencyKey: p.idempotencyKey } });
  if (existing) return existing.accountId === p.accountId && existing.receivedById === actor.id ? { ok: true, id: existing.id, duplicate: true } : { ok: false, error: "This payment reference is already used. Reload and try again." };
  const account = await db.businessAccount.findUnique({ where: { id: p.accountId }, select: { id: true, name: true } });
  if (!account) return { ok: false, error: "Account not found." };
  if (p.orderId) {
    const order = await db.accountOrder.findFirst({ where: { id: p.orderId, accountId: p.accountId }, select: { id: true } });
    if (!order) return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: { orderId: "That order is not on this account" } };
  }
  try {
    const row = await db.$transaction(async (tx) => {
      const r = await tx.accountPayment.create({
        data: { idempotencyKey: p.idempotencyKey, accountId: p.accountId, orderId: p.orderId, amount: money(p.amount).toFixed(2), method: p.method, paidOn: dayToDate(p.paidOn), reference: p.reference, notes: p.notes, receivedById: actor.id },
      });
      await writeAudit({ actorId: actor.id, action: "account.payment.create", entityType: "AccountPayment", entityId: r.id, metadata: { account: account.name, amount: r.amount.toFixed(2), method: p.method } }, tx);
      return r;
    });
    return { ok: true, id: row.id };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const again = await db.accountPayment.findUnique({ where: { idempotencyKey: p.idempotencyKey } });
      if (again) return { ok: true, id: again.id, duplicate: true };
    }
    throw e;
  }
}

/** A wrong payment is voided (kept for the record, no longer reduces the balance), never deleted. */
export async function voidPayment(actor: Actor, paymentId: string, reason: string): Promise<Result> {
  if (!can(actor, "accounts.manage")) return { ok: false, error: "Only an admin can void a payment." };
  const why = reason.trim();
  if (why.length < 3) return { ok: false, error: "Say why the payment is voided.", fieldErrors: { reason: "Say why the payment is voided" } };
  const p = await db.accountPayment.findUnique({ where: { id: paymentId } });
  if (!p) return { ok: false, error: "Payment not found." };
  if (p.voidedAt) return { ok: false, error: "This payment is already voided." };
  const done = await db.$transaction(async (tx) => {
    const r = await tx.accountPayment.updateMany({ where: { id: paymentId, voidedAt: null }, data: { voidedAt: new Date(), voidedById: actor.id, voidReason: why.slice(0, 300) } });
    if (r.count === 0) return false;
    await writeAudit({ actorId: actor.id, action: "account.payment.void", entityType: "AccountPayment", entityId: paymentId, metadata: { amount: p.amount.toFixed(2), reason: why } }, tx);
    return true;
  });
  return done ? { ok: true } : { ok: false, error: "This payment is already voided." };
}

/* ───────────────────────────── Queries ───────────────────────────── */

/** Balance of every account (or the given ones) in two grouped queries. */
export async function balances(accountIds?: string[]) {
  const where = accountIds ? { accountId: { in: accountIds } } : {};
  const [accounts, orders, payments] = await Promise.all([
    db.businessAccount.findMany({ where: accountIds ? { id: { in: accountIds } } : {}, select: { id: true, openingBalance: true } }),
    db.accountOrder.groupBy({ by: ["accountId"], where: { ...where, status: "FULFILLED" }, _sum: { total: true }, _count: true, _max: { orderDate: true } }),
    db.accountPayment.groupBy({ by: ["accountId"], where: { ...where, voidedAt: null }, _sum: { amount: true }, _max: { paidOn: true } }),
  ]);
  const out = new Map<string, { opening: string; purchases: string; paid: string; balance: string; orders: number; lastOrder: Date | null; lastPayment: Date | null }>();
  for (const a of accounts) {
    const o = orders.find((x) => x.accountId === a.id);
    const p = payments.find((x) => x.accountId === a.id);
    const purchases = d(o?._sum.total?.toString() ?? 0);
    const paid = d(p?._sum.amount?.toString() ?? 0);
    out.set(a.id, {
      opening: a.openingBalance.toFixed(2),
      purchases: purchases.toFixed(2),
      paid: paid.toFixed(2),
      balance: d(a.openingBalance.toString()).plus(purchases).minus(paid).toFixed(2),
      orders: o?._count ?? 0,
      lastOrder: o?._max.orderDate ?? null,
      lastPayment: p?._max.paidOn ?? null,
    });
  }
  return out;
}

export async function listAccounts(opts: { q?: string; status?: string }) {
  const q = opts.q?.trim();
  const number = q && /^(hr-?)?\d{1,6}$/i.test(q) ? Number(q.replace(/\D/g, "")) : null;
  const rows = await db.businessAccount.findMany({
    where: {
      ...(opts.status === "active" && { isActive: true }),
      ...(opts.status === "inactive" && { isActive: false, archivedAt: null }),
      ...(opts.status === "archived" && { archivedAt: { not: null } }),
      ...(opts.status === "current" && { archivedAt: null }),
      ...(q && { OR: [{ name: { contains: q, mode: "insensitive" } }, { contactName: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { whatsapp: { contains: q } }, { location: { contains: q, mode: "insensitive" } }, ...(number ? [{ number }] : [])] }),
    },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    include: { branch: { select: { name: true, code: true } } },
    take: 500,
  });
  const bal = await balances(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, ...bal.get(r.id)! }));
}

/* ───────────────────────────── Status / delete ───────────────────────────── */

export type AccountStatus = "active" | "inactive" | "archived";

/**
 * Active / Inactive / Archived. Inactive and archived accounts take no new orders (payments are still
 * accepted, so an old balance can be collected). Orders, payments and the ledger are never touched.
 */
export async function setAccountStatus(actor: Actor, id: string, status: AccountStatus): Promise<Result<{ balance: string }>> {
  if (!can(actor, "accounts.manage")) return { ok: false, error: "You are not allowed to change accounts." };
  const a = await db.businessAccount.findUnique({ where: { id } });
  if (!a) return { ok: false, error: "Account not found." };
  const data = status === "active" ? { isActive: true, archivedAt: null } : status === "inactive" ? { isActive: false, archivedAt: null } : { isActive: false, archivedAt: a.archivedAt ?? new Date() };
  const balance = (await balances([id])).get(id)!.balance;
  await db.$transaction(async (tx) => {
    await tx.businessAccount.update({ where: { id }, data });
    await writeAudit({ actorId: actor.id, action: `account.${status === "active" ? "activate" : status === "inactive" ? "deactivate" : "archive"}`, entityType: "BusinessAccount", entityId: id, metadata: { name: a.name, balance } }, tx);
  });
  return { ok: true, balance };
}

/** What stops an account from being deleted for good (orders, payments, an opening or current balance). */
export async function accountDeleteBlockers(id: string) {
  const [orders, payments, a] = await Promise.all([db.accountOrder.count({ where: { accountId: id } }), db.accountPayment.count({ where: { accountId: id } }), db.businessAccount.findUnique({ where: { id }, select: { openingBalance: true } })]);
  const balance = (await balances([id])).get(id)?.balance ?? "0.00";
  const reasons: string[] = [];
  if (orders) reasons.push(`${orders} order(s)`);
  if (payments) reasons.push(`${payments} payment(s)`);
  if (a && !a.openingBalance.isZero()) reasons.push("a previous balance");
  if (!d(balance).isZero()) reasons.push(`an outstanding balance of Rs ${balance}`);
  return { orders, payments, balance, reasons };
}

/** Permanently deletes an account only when it has no history at all. Otherwise it must be archived. */
export async function deleteAccount(actor: Actor, id: string): Promise<Result> {
  if (!can(actor, "accounts.manage")) return { ok: false, error: "You are not allowed to delete accounts." };
  const a = await db.businessAccount.findUnique({ where: { id } });
  if (!a) return { ok: false, error: "Account not found." };
  const b = await accountDeleteBlockers(id);
  if (b.reasons.length) return { ok: false, error: `This account has ${b.reasons.join(", ")}, so it cannot be deleted. Archive it instead — its history stays available.` };
  try {
    await db.$transaction(async (tx) => {
      await tx.businessAccount.delete({ where: { id } });
      await writeAudit({ actorId: actor.id, action: "account.delete", entityType: "BusinessAccount", entityId: id, metadata: { name: a.name, number: a.number } }, tx);
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2003" || e.code === "P2014")) return { ok: false, error: "This account has records linked to it, so it cannot be deleted. Archive it instead." };
    throw e;
  }
  return { ok: true };
}

/** Everything the account page needs: the account, its orders and payments (ledger rows) and branch names. */
export async function getAccountLedger(id: string) {
  const account = await db.businessAccount.findUnique({ where: { id }, include: { branch: { select: { id: true, name: true } } } });
  if (!account) return null;
  const [orders, payments] = await Promise.all([
    db.accountOrder.findMany({
      where: { accountId: id },
      orderBy: [{ orderDate: "asc" }, { createdAt: "asc" }],
      include: { items: { orderBy: { sortOrder: "asc" } }, branch: { select: { name: true, code: true } }, createdBy: { select: { name: true } } },
    }),
    db.accountPayment.findMany({ where: { accountId: id }, orderBy: [{ paidOn: "asc" }, { createdAt: "asc" }], include: { receivedBy: { select: { name: true } }, order: { select: { number: true } } } }),
  ]);
  const ledgerOrders: LedgerOrder[] = orders.map((o) => ({
    id: o.id,
    number: o.number,
    day: dateToDay(o.orderDate),
    createdAt: o.createdAt,
    total: o.total.toString(),
    status: o.status,
    itemCount: o.items.length,
    summary: o.items
      .slice(0, 3)
      .map((i) => i.productName)
      .join(", ") + (o.items.length > 3 ? ` +${o.items.length - 3} more` : ""),
  }));
  const ledgerPayments: LedgerPayment[] = payments.map((p) => ({
    id: p.id,
    number: p.number,
    day: dateToDay(p.paidOn),
    createdAt: p.createdAt,
    amount: p.amount.toString(),
    method: p.method,
    reference: p.reference,
    voided: !!p.voidedAt,
    receivedBy: p.receivedBy.name,
    notes: p.notes,
  }));
  return { account, orders, payments, ledgerOrders, ledgerPayments };
}
export type AccountLedger = NonNullable<Awaited<ReturnType<typeof getAccountLedger>>>;

/** Orders, payments and product totals of all accounts in a day range, for the reports page. */
export async function accountsReport(from: string | null, to: string | null, accountId?: string | null) {
  const range = from && to ? { gte: dayToDate(from), lte: dayToDate(to) } : undefined;
  const [accounts, orders, payments, items] = await Promise.all([
    db.businessAccount.findMany({ where: accountId ? { id: accountId } : {}, orderBy: { name: "asc" }, select: { id: true, number: true, name: true, kind: true, isActive: true, openingBalance: true } }),
    db.accountOrder.groupBy({ by: ["accountId"], where: { status: "FULFILLED", ...(range && { orderDate: range }), ...(accountId && { accountId }) }, _sum: { total: true }, _count: true }),
    db.accountPayment.groupBy({ by: ["accountId"], where: { voidedAt: null, ...(range && { paidOn: range }), ...(accountId && { accountId }) }, _sum: { amount: true }, _count: true }),
    db.accountOrderItem.groupBy({
      by: ["productId", "productName", "unit", "unitLabel"],
      where: { order: { status: "FULFILLED", ...(range && { orderDate: range }), ...(accountId && { accountId }) } },
      _sum: { quantity: true, lineTotal: true },
      _count: true,
      orderBy: { _sum: { lineTotal: "desc" } },
    }),
  ]);
  const all = await balances(accounts.map((a) => a.id));
  // Balance on the day before `from`, so a range shows opening → purchases − payments → closing.
  let before: Map<string, string> | null = null;
  if (from) {
    const lt = dayToDate(from);
    const [ob, pb] = await Promise.all([
      db.accountOrder.groupBy({ by: ["accountId"], where: { status: "FULFILLED", orderDate: { lt }, ...(accountId && { accountId }) }, _sum: { total: true } }),
      db.accountPayment.groupBy({ by: ["accountId"], where: { voidedAt: null, paidOn: { lt }, ...(accountId && { accountId }) }, _sum: { amount: true } }),
    ]);
    before = new Map(
      accounts.map((a) => [
        a.id,
        d(a.openingBalance.toString())
          .plus(d(ob.find((x) => x.accountId === a.id)?._sum.total?.toString() ?? 0))
          .minus(d(pb.find((x) => x.accountId === a.id)?._sum.amount?.toString() ?? 0))
          .toFixed(2),
      ]),
    );
  }
  const rows = accounts.map((a) => {
    const o = orders.find((x) => x.accountId === a.id);
    const p = payments.find((x) => x.accountId === a.id);
    const previous = before ? before.get(a.id)! : a.openingBalance.toFixed(2);
    const purchases = d(o?._sum.total?.toString() ?? 0);
    const paid = d(p?._sum.amount?.toString() ?? 0);
    const closing = d(previous).plus(purchases).minus(paid);
    return { ...a, previous, purchases: purchases.toFixed(2), paid: paid.toFixed(2), closing: (to && from ? closing : d(all.get(a.id)!.balance)).toFixed(2), orders: o?._count ?? 0, payments: p?._count ?? 0, balanceNow: all.get(a.id)!.balance };
  });
  return { rows, products: items };
}

export async function paymentHistory(from: string | null, to: string | null, accountId?: string | null) {
  const range = from && to ? { gte: dayToDate(from), lte: dayToDate(to) } : undefined;
  return db.accountPayment.findMany({
    where: { ...(range && { paidOn: range }), ...(accountId && { accountId }) },
    orderBy: [{ paidOn: "desc" }, { createdAt: "desc" }],
    include: { account: { select: { id: true, number: true, name: true } }, receivedBy: { select: { name: true } }, order: { select: { number: true } } },
    take: 1000,
  });
}
