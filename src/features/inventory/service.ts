import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { d, money } from "@/lib/calculations/money";
import { applyMovements, soldLines, type MoveLine } from "./ledger";
import { toBaseUnit } from "./units";
import { PAYMENT_METHODS } from "@/lib/payment-methods";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const MAX_QTY = d(1_000_000);
const qtyText = z.string().trim().regex(/^\d{1,7}(\.\d{1,3})?$/, "Enter a quantity like 40 or 12.5");

/** Loads the items and checks each quantity against its unit. */
async function resolveItems(lines: { productId: string; variantId: string | null; quantity: string; entryUnit?: string }[], allowNegative = false) {
  const products = await db.product.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.productId))] } }, include: { variants: true } });
  const byId = new Map(products.map((p) => [p.id, p]));
  const out: MoveLine[] = [];
  for (const l of lines) {
    const p = byId.get(l.productId);
    if (!p) return { ok: false as const, error: "An item no longer exists. Reload the page." };
    const v = l.variantId ? p.variants.find((x) => x.id === l.variantId) : null;
    if (l.variantId && !v) return { ok: false as const, error: `${p.name}: option not found.` };
    if (!l.variantId && p.variants.length > 0) return { ok: false as const, error: `${p.name}: choose the option (size / cut).` };
    const raw = l.quantity.trim();
    const neg = allowNegative && raw.startsWith("-");
    const parsed = qtyText.safeParse(neg ? raw.slice(1) : raw);
    if (!parsed.success) return { ok: false as const, error: `${p.name}: ${parsed.error.issues[0].message}` };
    const base = toBaseUnit(parsed.data, p.unit, l.entryUnit);
    if (base.isZero()) continue;
    if (base.greaterThan(MAX_QTY)) return { ok: false as const, error: `${p.name}: quantity is too large.` };
    if (!p.allowDecimal && !base.isInteger()) return { ok: false as const, error: `${p.name} is counted in whole units.` };
    if (base.decimalPlaces() > 3) return { ok: false as const, error: `${p.name}: at most 3 decimals in ${p.unit === "GRAM" ? "g" : "kg"}.` };
    out.push({ productId: p.id, variantId: v?.id ?? null, quantity: neg ? base.negated() : base, name: v ? `${p.name} — ${v.name}` : p.name, unit: p.unit, unitLabel: p.unit === "CUSTOM" ? p.unitLabel : null });
  }
  return { ok: true as const, lines: out };
}

const lineSchema = z.object({ productId: z.string().min(1), variantId: z.string().nullable(), quantity: z.string().max(14), entryUnit: z.string().max(10).optional() });

export const assignSchema = z.object({
  idempotencyKey: z.string().uuid(),
  branchId: z.string().min(1),
  note: z.string().trim().max(200).optional(),
  lines: z.array(lineSchema).min(1, "Enter a quantity for at least one item.").max(500),
});

/** Admin assigns stock to a branch: one numbered transfer (LHR-T00001) with all its items. */
export async function assignStock(actor: Actor, input: unknown): Promise<Result<{ transfer: { id: string; transferNo: string; items: number; duplicate?: boolean } }>> {
  const parsed = assignSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid stock entry." };
  const t = parsed.data;
  if (!can(actor, "stock.transfer")) return { ok: false, error: "Only the admin can assign stock to branches." };
  const existing = await db.stockTransfer.findUnique({ where: { idempotencyKey: t.idempotencyKey }, include: { _count: { select: { movements: true } } } });
  if (existing) return { ok: true, transfer: { id: existing.id, transferNo: existing.transferNo, items: existing._count.movements, duplicate: true } };
  const items = await resolveItems(t.lines.filter((l) => l.quantity.trim() !== "" && l.quantity.trim() !== "0"));
  if (!items.ok) return items;
  if (items.lines.length === 0) return { ok: false, error: "Enter a quantity for at least one item." };
  try {
    const transfer = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ code: string; transferCounter: number }[]>`
        UPDATE "Branch" SET "transferCounter" = "transferCounter" + 1, "updatedAt" = now()
        WHERE "id" = ${t.branchId} AND "isActive" = true RETURNING "code", "transferCounter"`;
      if (!rows[0]) throw new Error("BRANCH_NOT_ACTIVE");
      const transferNo = `${rows[0].code}-T${String(Number(rows[0].transferCounter)).padStart(5, "0")}`;
      const tr = await tx.stockTransfer.create({ data: { transferNo, idempotencyKey: t.idempotencyKey, branchId: t.branchId, note: t.note || null, createdById: actor.id } });
      await applyMovements(tx, { branchId: t.branchId, actorId: actor.id, type: "TRANSFER_IN", transferId: tr.id, reason: t.note || null }, items.lines);
      await tx.auditLog.create({ data: { actorId: actor.id, action: "stock.transfer", entityType: "StockTransfer", entityId: tr.id, branchId: t.branchId, metadata: { transferNo, items: items.lines.length } } });
      return tr;
    });
    return { ok: true, transfer: { id: transfer.id, transferNo: transfer.transferNo, items: items.lines.length } };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const tr = await db.stockTransfer.findUnique({ where: { idempotencyKey: t.idempotencyKey } });
      if (tr) return { ok: true, transfer: { id: tr.id, transferNo: tr.transferNo, items: items.lines.length, duplicate: true } };
    }
    if (e instanceof Error && e.message === "BRANCH_NOT_ACTIVE") return { ok: false, error: "This branch is not active." };
    throw e;
  }
}

export const adjustSchema = z.object({
  branchId: z.string().min(1),
  productId: z.string().min(1),
  variantId: z.string().nullable(),
  direction: z.enum(["ADD", "REMOVE"]),
  quantity: z.string().max(14),
  entryUnit: z.string().max(10).optional(),
  reason: z.string().trim().min(3, "Write the reason (e.g. damaged, counting correction).").max(200),
});

/** Manual correction (damage, counting error, wastage…). Admin only; the reason and user are recorded. */
export async function adjustStock(actor: Actor, input: unknown): Promise<Result<{ balance: string }>> {
  const parsed = adjustSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid adjustment." };
  const a = parsed.data;
  if (!can(actor, "stock.adjust")) return { ok: false, error: "Only the admin can correct stock." };
  const branch = await db.branch.findUnique({ where: { id: a.branchId } });
  if (!branch) return { ok: false, error: "Branch not found." };
  const items = await resolveItems([{ productId: a.productId, variantId: a.variantId, quantity: `${a.direction === "REMOVE" ? "-" : ""}${a.quantity}`, entryUnit: a.entryUnit }], true);
  if (!items.ok) return items;
  if (items.lines.length === 0) return { ok: false, error: "Enter a quantity." };
  const res = await db.$transaction(async (tx) => {
    const out = await applyMovements(tx, { branchId: a.branchId, actorId: actor.id, type: "ADJUSTMENT", reason: a.reason }, items.lines);
    await tx.auditLog.create({ data: { actorId: actor.id, action: "stock.adjust", entityType: "Product", entityId: a.productId, branchId: a.branchId, metadata: { variantId: a.variantId, quantity: out[0].quantity, reason: a.reason } } });
    return out[0];
  });
  return { ok: true, balance: res.balanceAfter };
}

/** "Running low" level for one item at one branch (empty = automatic). */
export async function setReorderLevel(actor: Actor, input: { branchId: string; productId: string; variantId: string | null; level: string }): Promise<Result> {
  if (!can(actor, "stock.adjust")) return { ok: false, error: "Only the admin can set low-stock levels." };
  const lvl = input.level.trim();
  if (lvl && !/^\d{1,7}(\.\d{1,3})?$/.test(lvl)) return { ok: false, error: "Enter a number like 10 or 2.5." };
  const variantKey = input.variantId ?? "";
  await db.branchStock.upsert({
    where: { branchId_productId_variantKey: { branchId: input.branchId, productId: input.productId, variantKey } },
    create: { branchId: input.branchId, productId: input.productId, variantId: input.variantId, variantKey, reorderLevel: lvl || null },
    update: { reorderLevel: lvl || null },
  });
  return { ok: true };
}

/** Cancels a whole invoice: the sale no longer counts and every item goes back to the branch's stock (once). */
export async function voidSale(actor: Actor, saleId: string, reason: string): Promise<Result> {
  const why = reason.trim();
  if (why.length < 3) return { ok: false, error: "Write why the invoice is cancelled." };
  const sale = await db.sale.findUnique({ where: { id: saleId }, include: { items: true } });
  if (!sale) return { ok: false, error: "Invoice not found." };
  if (!can(actor, "sales.void", { branchId: sale.branchId })) return { ok: false, error: "Only a manager or the admin can cancel invoices." };
  if (sale.status === "VOIDED") return { ok: false, error: "This invoice is already cancelled." };
  if (sale.status !== "COMPLETED") return { ok: false, error: "Items were already returned from this invoice; it cannot be cancelled as a whole." };
  const done = await db.$transaction(async (tx) => {
    const res = await tx.sale.updateMany({ where: { id: saleId, status: "COMPLETED" }, data: { status: "VOIDED", voidedAt: new Date(), voidedById: actor.id, voidReason: why.slice(0, 200) } });
    if (res.count === 0) return false;
    await applyMovements(tx, { branchId: sale.branchId, actorId: actor.id, type: "SALE_VOID", saleId, reason: why.slice(0, 200) }, soldLines(sale.items, 1));
    await tx.auditLog.create({ data: { actorId: actor.id, action: "sale.void", entityType: "Sale", entityId: saleId, branchId: sale.branchId, metadata: { receiptNo: sale.receiptNo, reason: why.slice(0, 200) } } });
    return true;
  });
  return done ? { ok: true } : { ok: false, error: "The invoice was changed meanwhile. Reload and try again." };
}

export const returnSchema = z.object({
  saleId: z.string().min(1),
  reason: z.string().trim().min(3, "Write the reason for the return.").max(200),
  method: z.enum(PAYMENT_METHODS).default("CASH"),
  lines: z.array(z.object({ saleItemId: z.string().min(1), quantity: z.string().max(14) })).min(1).max(200),
});

/** How much of each invoice line can still come back. */
export async function returnable(saleId: string) {
  const sale = await db.sale.findUnique({ where: { id: saleId }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  if (!sale) return null;
  const back = await db.stockMovement.groupBy({ by: ["productId", "variantKey"], where: { type: "RETURN", returnOfSaleId: saleId }, _sum: { quantity: true } });
  const left = new Map(back.map((b) => [`${b.productId}|${b.variantKey}`, d(b._sum.quantity?.toString() ?? 0)]));
  // Lines of the same item share what was already returned (first line first).
  return {
    sale,
    items: sale.items.map((i) => {
      const key = `${i.productId}|${i.variantId ?? ""}`;
      const already = left.get(key) ?? d(0);
      const take = d(i.quantity.toString()).lessThan(already) ? d(i.quantity.toString()) : already;
      left.set(key, already.minus(take));
      return { item: i, returned: take, remaining: d(i.quantity.toString()).minus(take) };
    }),
  };
}

/**
 * Customer brings items back: stock returns to the branch and the money is recorded as a refund
 * (share of the bill, so discounts and tax are returned in proportion). Never more than was sold.
 */
export async function returnItems(actor: Actor, input: unknown): Promise<Result<{ refund: string }>> {
  const parsed = returnSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid return." };
  const r = parsed.data;
  const info = await returnable(r.saleId);
  if (!info) return { ok: false, error: "Invoice not found." };
  const { sale } = info;
  if (!can(actor, "sales.refund", { branchId: sale.branchId })) return { ok: false, error: "Only a manager or the admin can take returns." };
  if (sale.status === "VOIDED" || sale.status === "REFUNDED") return { ok: false, error: "Nothing left to return on this invoice." };
  const moves: MoveLine[] = [];
  let share = d(0);
  for (const l of r.lines) {
    if (!l.quantity.trim() || d(l.quantity.trim() || 0).isZero()) continue;
    if (!/^\d{1,7}(\.\d{1,3})?$/.test(l.quantity.trim())) return { ok: false, error: "Enter return quantities like 1 or 0.5." };
    const row = info.items.find((x) => x.item.id === l.saleItemId);
    if (!row) return { ok: false, error: "Item not on this invoice." };
    const q = d(l.quantity.trim());
    if (q.greaterThan(row.remaining)) return { ok: false, error: `${row.item.name}: only ${row.remaining.toString()} can be returned.` };
    if (!row.item.productId) return { ok: false, error: `${row.item.name} was deleted from the catalogue and cannot be returned to stock.` };
    moves.push({ productId: row.item.productId, variantId: row.item.variantId, quantity: q, name: row.item.name, unit: row.item.unit, unitLabel: row.item.unitLabel });
    share = share.plus(d(row.item.lineTotal.toString()).times(q).dividedBy(d(row.item.quantity.toString())));
  }
  if (moves.length === 0) return { ok: false, error: "Enter how much is returned." };
  const subtotal = d(sale.subtotal.toString());
  const grand = d(sale.grandTotal.toString());
  const already = d(sale.refundedTotal.toString());
  const allBack = info.items.every((x) => {
    const m = r.lines.find((l) => l.saleItemId === x.item.id);
    return x.remaining.minus(d(m?.quantity.trim() || 0)).isZero();
  });
  let refund = allBack ? grand.minus(already) : money(subtotal.isZero() ? 0 : share.times(grand).dividedBy(subtotal));
  if (refund.greaterThan(grand.minus(already))) refund = grand.minus(already);
  const done = await db.$transaction(async (tx) => {
    // Lock the invoice so two returns at once cannot both pass the limit.
    const cur = await tx.$queryRaw<{ refundedTotal: Prisma.Decimal; status: string }[]>`SELECT "refundedTotal", "status" FROM "Sale" WHERE "id" = ${sale.id} FOR UPDATE`;
    if (!cur[0] || !d(cur[0].refundedTotal.toString()).equals(already) || cur[0].status !== sale.status) return false;
    await applyMovements(tx, { branchId: sale.branchId, actorId: actor.id, type: "RETURN", returnOfSaleId: sale.id, reason: r.reason }, moves);
    await tx.refund.create({ data: { saleId: sale.id, amount: refund.toFixed(2), method: r.method, reason: r.reason, createdById: actor.id } });
    await tx.sale.update({ where: { id: sale.id }, data: { refundedTotal: already.plus(refund).toFixed(2), status: allBack ? "REFUNDED" : "PARTIALLY_REFUNDED" } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "sale.return", entityType: "Sale", entityId: sale.id, branchId: sale.branchId, metadata: { receiptNo: sale.receiptNo, refund: refund.toFixed(2), items: moves.length, reason: r.reason } } });
    return true;
  });
  return done ? { ok: true, refund: refund.toFixed(2) } : { ok: false, error: "The invoice was changed meanwhile. Reload and try again." };
}
