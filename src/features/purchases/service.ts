import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { writeAudit } from "@/lib/audit";
import { d, type Decimal } from "@/lib/calculations/money";
import { applyMovements, type MoveLine } from "@/features/inventory/ledger";
import { BULK_UNITS, BULK_UNIT_SHORT, baseUnitOf, bulkQty, issueNo, purchaseNo, purchaseTotals, sameFamily, toBase, type BulkUnitKey } from "./units";

type Tx = Prisma.TransactionClient;
export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; fieldErrors?: Record<string, string>; duplicateOf?: string };

const MAX_QTY = d("100000000");
const NO_PERM = { ok: false as const, error: "Only the admin can manage bulk purchases." };

/** A refusal raised inside a transaction (rolls everything back) and shown to the user. */
class Refusal extends Error {}

const qtyText = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,3})?$/, "Enter a number like 30 or 12.5 (at most 3 decimals).")
  .refine((v) => d(v).greaterThan(0), "Must be more than 0.")
  .refine((v) => d(v).lessThan(MAX_QTY), "Too large.");
const moneyText = (msg = "Enter an amount like 8000 or 8000.50.") =>
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, msg)
    .refine((v) => d(v).lessThan(MAX_QTY), "Too large.");
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);
const unitSchema = z.enum(BULK_UNITS);

/** "2026-12-06T09:30" typed in Pakistan time → instant. Empty → now. Refuses dates in the future. */
function parseWhen(v: string | undefined, field: string): Date {
  if (!v) return new Date();
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/.exec(v.trim());
  const t = m ? new Date(`${m[1]}T${m[2] ?? "12:00"}:00+05:00`) : new Date(NaN);
  if (Number.isNaN(t.getTime())) throw new Refusal(`${field}: enter a valid date and time.`);
  if (t.getTime() > Date.now() + 10 * 60_000) throw new Refusal(`${field} cannot be in the future.`);
  return t;
}

/** Changes an item's raw stock and records the movement. Never lets raw stock go below zero. */
async function moveRaw(
  tx: Tx,
  itemId: string,
  delta: Decimal,
  m: { type: Prisma.RawMovementCreateManyInput["type"]; actorId: string; purchaseId?: string; issueId?: string; reason?: string | null; at?: Date },
) {
  const q = delta.toFixed(3);
  const rows = await tx.$queryRaw<{ quantity: Prisma.Decimal; unit: BulkUnitKey; name: string }[]>`
    UPDATE "RawItem" SET "quantity" = "quantity" + ${q}::numeric, "updatedAt" = now()
    WHERE "id" = ${itemId} AND "quantity" + ${q}::numeric >= 0
    RETURNING "quantity", "unit", "name"`;
  if (!rows[0]) {
    const item = await tx.rawItem.findUnique({ where: { id: itemId } });
    if (!item) throw new Refusal("This item no longer exists.");
    const b = baseUnitOf(item.unit);
    throw new Refusal(`Not enough ${item.name} in raw stock. Available: ${bulkQty(item.quantity.toString(), b)}, needed: ${bulkQty(delta.abs(), b)}.`);
  }
  await tx.rawMovement.create({
    data: {
      itemId,
      type: m.type,
      quantity: q,
      balanceAfter: rows[0].quantity.toString(),
      purchaseId: m.purchaseId ?? null,
      issueId: m.issueId ?? null,
      reason: m.reason ?? null,
      createdById: m.actorId,
      ...(m.at && { createdAt: m.at }),
    },
  });
  return d(rows[0].quantity.toString());
}

async function run<R>(fn: () => Promise<R>): Promise<R | { ok: false; error: string }> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, error: e.message };
    throw e;
  }
}

/* ─── Items ───────────────────────────────────────────── */

const itemSchema = z.object({ name: z.string().trim().min(2, "Enter the item name.").max(80), unit: unitSchema });

/** Finds an item by name (any letter case) or creates it. Its unit family (weight / count) cannot change later. */
async function findOrCreateItem(tx: Tx, name: string, unit: BulkUnitKey) {
  const found = await tx.rawItem.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
  if (found) {
    if (!sameFamily(found.unit, unit)) throw new Refusal(`${found.name} is kept by ${baseUnitOf(found.unit) === "KG" ? "weight" : "count"}. Use ${baseUnitOf(found.unit) === "KG" ? "Mann, KG or Grams" : "PCS or Dozen"}.`);
    if (!found.isActive) await tx.rawItem.update({ where: { id: found.id }, data: { isActive: true } });
    return found;
  }
  return tx.rawItem.create({ data: { name, unit } });
}

export async function saveRawItem(actor: Actor, id: string, input: unknown): Promise<Result> {
  if (!can(actor, "purchase.manage")) return NO_PERM;
  const p = itemSchema.extend({ isActive: z.boolean() }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const item = await db.rawItem.findUnique({ where: { id } });
  if (!item) return { ok: false, error: "Item not found." };
  if (!sameFamily(item.unit, p.data.unit)) return { ok: false, error: "A weighed item cannot be switched to pieces (or the other way). Create a new item instead." };
  const clash = await db.rawItem.findFirst({ where: { id: { not: id }, name: { equals: p.data.name, mode: "insensitive" } } });
  if (clash) return { ok: false, error: `Another item is already called ${clash.name}.` };
  await db.$transaction(async (tx) => {
    await tx.rawItem.update({ where: { id }, data: { name: p.data.name, unit: p.data.unit, isActive: p.data.isActive } });
    await writeAudit({ actorId: actor.id, action: "rawItem.update", entityType: "RawItem", entityId: id, metadata: { from: { name: item.name, unit: item.unit, isActive: item.isActive }, to: p.data } }, tx);
  });
  return { ok: true };
}

/* ─── Purchases ───────────────────────────────────────── */

const purchaseSchema = z.object({
  idempotencyKey: z.string().uuid(),
  itemName: z.string().trim().min(2, "Enter the item name.").max(80),
  purchasedAt: z.string().max(20).optional(),
  supplier: optText(120),
  quantity: qtyText,
  unit: unitSchema,
  rate: moneyText("Enter the rate like 8000."),
  expenses: moneyText().optional().default("0"),
  notes: optText(500),
  /** Set after the user saw the "looks like a duplicate" warning and still wants to save. */
  confirmDuplicate: z.boolean().optional(),
});

export type PurchaseInput = z.input<typeof purchaseSchema>;

/** Records a bulk purchase: e.g. 30 Mann × Rs 8,000 + Rs 2,000 expenses = Rs 242,000, and adds 1,200 kg to raw stock. */
export async function recordPurchase(actor: Actor, input: unknown): Promise<Result<{ id: string; number: string; duplicate?: boolean }>> {
  if (!can(actor, "purchase.manage")) return NO_PERM;
  const parsed = purchaseSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const p = parsed.data;
  const again = await db.bulkPurchase.findUnique({ where: { idempotencyKey: p.idempotencyKey } });
  if (again) return { ok: true, id: again.id, number: purchaseNo(again.number), duplicate: true };
  return run(async () => {
    const at = parseWhen(p.purchasedAt, "Purchase date");
    const { subtotal, grandTotal } = purchaseTotals(p.quantity, p.rate, p.expenses);
    const base = toBase(p.quantity, p.unit);
    if (base.decimalPlaces() > 3) throw new Refusal("Quantity is too precise. Use at most 3 decimals in kg.");
    if (!p.confirmDuplicate) {
      const same = await db.bulkPurchase.findFirst({
        where: { voidedAt: null, item: { name: { equals: p.itemName, mode: "insensitive" } }, quantity: p.quantity, unit: p.unit, rate: p.rate, supplier: p.supplier, createdAt: { gte: new Date(Date.now() - 30 * 60_000) } },
        orderBy: { createdAt: "desc" },
      });
      // A double click / retry of this same form (saved by the other request a moment ago) is not a second purchase.
      if (same?.idempotencyKey === p.idempotencyKey) return { ok: true, id: same.id, number: purchaseNo(same.number), duplicate: true };
      if (same) return { ok: false, error: `${purchaseNo(same.number)} with the same item, quantity, rate and supplier was saved a few minutes ago. Is this a second purchase?`, duplicateOf: same.id };
    }
    try {
      const out = await db.$transaction(async (tx) => {
        const item = await findOrCreateItem(tx, p.itemName, p.unit);
        const bp = await tx.bulkPurchase.create({
          data: {
            idempotencyKey: p.idempotencyKey,
            itemId: item.id,
            purchasedAt: at,
            supplier: p.supplier,
            quantity: p.quantity,
            unit: p.unit,
            baseQuantity: base.toFixed(3),
            rate: p.rate,
            subtotal: subtotal.toFixed(2),
            expenses: p.expenses,
            grandTotal: grandTotal.toFixed(2),
            notes: p.notes,
            createdById: actor.id,
          },
        });
        await moveRaw(tx, item.id, base, { type: "PURCHASE", actorId: actor.id, purchaseId: bp.id, reason: p.supplier ? `From ${p.supplier}` : null });
        await writeAudit({ actorId: actor.id, action: "purchase.create", entityType: "BulkPurchase", entityId: bp.id, metadata: { number: purchaseNo(bp.number), item: item.name, quantity: p.quantity, unit: p.unit, rate: p.rate, expenses: p.expenses, total: grandTotal.toFixed(2) } }, tx);
        return bp;
      });
      return { ok: true, id: out.id, number: purchaseNo(out.number) };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        const bp = await db.bulkPurchase.findUnique({ where: { idempotencyKey: p.idempotencyKey } });
        if (bp) return { ok: true, id: bp.id, number: purchaseNo(bp.number), duplicate: true };
      }
      throw e;
    }
  });
}

const editSchema = z.object({
  editCount: z.number().int().min(0),
  purchasedAt: z.string().max(20).optional(),
  supplier: optText(120),
  quantity: qtyText,
  unit: unitSchema,
  rate: moneyText("Enter the rate like 8000."),
  expenses: moneyText().optional().default("0"),
  notes: optText(500),
  reason: z.string().trim().min(3, "Write why the purchase is being corrected.").max(200),
});

/** Base quantity still counted in stock for a purchase (bought − returned), unless voided. */
const effectiveBase = (p: { baseQuantity: Prisma.Decimal | string; returnedQty: Prisma.Decimal | string; unit: BulkUnitKey; voidedAt: Date | null }) =>
  p.voidedAt ? d(0) : d(p.baseQuantity.toString()).minus(toBase(p.returnedQty.toString(), p.unit));

/** Claims the purchase for this change: fails if someone else changed it since the page was opened. */
async function claim(tx: Tx, id: string, editCount: number) {
  const n = await tx.bulkPurchase.updateMany({ where: { id, editCount, voidedAt: null }, data: { editCount: { increment: 1 } } });
  if (n.count !== 1) throw new Refusal("This purchase was changed by someone else (or cancelled). Reload the page and try again.");
}

/** Corrects a purchase. Stock moves by the difference; the old and new values are kept in the audit log. */
export async function editPurchase(actor: Actor, id: string, input: unknown): Promise<Result> {
  if (!can(actor, "purchase.manage")) return NO_PERM;
  const parsed = editSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const p = parsed.data;
  return run(async () => {
    const old = await db.bulkPurchase.findUnique({ where: { id }, include: { item: true } });
    if (!old) return { ok: false, error: "Purchase not found." };
    if (old.voidedAt) return { ok: false, error: "This purchase was cancelled and cannot be edited." };
    if (!sameFamily(old.item.unit, p.unit)) return { ok: false, error: `${old.item.name} is kept by ${baseUnitOf(old.item.unit) === "KG" ? "weight" : "count"}.` };
    const returned = toBase(old.returnedQty.toString(), old.unit);
    const base = toBase(p.quantity, p.unit);
    if (base.lessThan(returned)) return { ok: false, error: `${bulkQty(returned, baseUnitOf(p.unit))} was already returned to the supplier. The quantity cannot be less than that.` };
    const at = parseWhen(p.purchasedAt, "Purchase date");
    const { subtotal, grandTotal } = purchaseTotals(p.quantity, p.rate, p.expenses);
    // Returned quantity is stored in the purchase unit; re-express it in the new unit.
    const returnedQty = returned.dividedBy(toBase(1, p.unit)).toDecimalPlaces(3);
    const delta = base.minus(returned).minus(effectiveBase({ ...old, voidedAt: null }));
    await db.$transaction(async (tx) => {
      await claim(tx, id, p.editCount);
      await tx.bulkPurchase.update({
        where: { id },
        data: { purchasedAt: at, supplier: p.supplier, quantity: p.quantity, unit: p.unit, baseQuantity: base.toFixed(3), rate: p.rate, subtotal: subtotal.toFixed(2), expenses: p.expenses, grandTotal: grandTotal.toFixed(2), returnedQty: returnedQty.toFixed(3), notes: p.notes },
      });
      if (!delta.isZero()) await moveRaw(tx, old.itemId, delta, { type: "PURCHASE_EDIT", actorId: actor.id, purchaseId: id, reason: p.reason });
      await writeAudit(
        {
          actorId: actor.id,
          action: "purchase.edit",
          entityType: "BulkPurchase",
          entityId: id,
          metadata: {
            number: purchaseNo(old.number),
            reason: p.reason,
            from: { purchasedAt: old.purchasedAt.toISOString(), supplier: old.supplier, quantity: old.quantity.toString(), unit: old.unit, rate: old.rate.toString(), expenses: old.expenses.toString(), total: old.grandTotal.toString(), notes: old.notes },
            to: { purchasedAt: at.toISOString(), supplier: p.supplier, quantity: p.quantity, unit: p.unit, rate: p.rate, expenses: p.expenses, total: grandTotal.toFixed(2), notes: p.notes },
            stockChange: delta.toFixed(3),
          },
        },
        tx,
      );
    });
    return { ok: true };
  });
}

const returnSchema = z.object({ editCount: z.number().int().min(0), quantity: qtyText, amount: moneyText().optional().default("0"), reason: z.string().trim().min(3, "Write why it is being returned.").max(200) });

/** Part (or all) of a purchase goes back to the supplier: raw stock goes down, the refund is recorded. */
export async function returnPurchase(actor: Actor, id: string, input: unknown): Promise<Result> {
  if (!can(actor, "purchase.manage")) return NO_PERM;
  const parsed = returnSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const r = parsed.data;
  return run(async () => {
    const bp = await db.bulkPurchase.findUnique({ where: { id } });
    if (!bp) return { ok: false, error: "Purchase not found." };
    if (bp.voidedAt) return { ok: false, error: "This purchase was cancelled." };
    const left = d(bp.quantity.toString()).minus(bp.returnedQty.toString());
    if (d(r.quantity).greaterThan(left)) return { ok: false, error: `Only ${bulkQty(left, bp.unit)} of this purchase can still be returned.` };
    const amountLeft = d(bp.grandTotal.toString()).minus(bp.returnedAmount.toString());
    if (d(r.amount).greaterThan(amountLeft)) return { ok: false, error: `The refund cannot be more than Rs ${amountLeft.toFixed(2)}.` };
    const base = toBase(r.quantity, bp.unit);
    await db.$transaction(async (tx) => {
      await claim(tx, id, r.editCount);
      await tx.bulkPurchase.update({ where: { id }, data: { returnedQty: { increment: r.quantity }, returnedAmount: { increment: r.amount } } });
      await moveRaw(tx, bp.itemId, base.negated(), { type: "PURCHASE_RETURN", actorId: actor.id, purchaseId: id, reason: r.reason });
      await writeAudit({ actorId: actor.id, action: "purchase.return", entityType: "BulkPurchase", entityId: id, metadata: { number: purchaseNo(bp.number), quantity: r.quantity, unit: bp.unit, refund: r.amount, reason: r.reason } }, tx);
    });
    return { ok: true };
  });
}

/** Cancels a purchase entered by mistake. Kept on record (marked cancelled); its stock is removed. */
export async function voidPurchase(actor: Actor, id: string, reason: string): Promise<Result> {
  if (!can(actor, "purchase.manage")) return NO_PERM;
  const why = reason.trim();
  if (why.length < 3) return { ok: false, error: "Write why the purchase is being cancelled." };
  return run(async () => {
    const bp = await db.bulkPurchase.findUnique({ where: { id } });
    if (!bp) return { ok: false, error: "Purchase not found." };
    if (bp.voidedAt) return { ok: false, error: "Already cancelled." };
    const left = effectiveBase(bp);
    await db.$transaction(async (tx) => {
      await claim(tx, id, bp.editCount);
      await tx.bulkPurchase.update({ where: { id }, data: { voidedAt: new Date(), voidReason: why.slice(0, 200) } });
      if (!left.isZero()) await moveRaw(tx, bp.itemId, left.negated(), { type: "PURCHASE_VOID", actorId: actor.id, purchaseId: id, reason: why.slice(0, 200) });
      await writeAudit({ actorId: actor.id, action: "purchase.void", entityType: "BulkPurchase", entityId: id, metadata: { number: purchaseNo(bp.number), reason: why.slice(0, 200), stockRemoved: left.toFixed(3) } }, tx);
    });
    return { ok: true };
  });
}

/* ─── Issue / convert raw stock ───────────────────────── */

const issueSchema = z
  .object({
    idempotencyKey: z.string().uuid(),
    itemId: z.string().min(1, "Choose the raw item."),
    issuedAt: z.string().max(20).optional(),
    quantity: qtyText,
    unit: unitSchema,
    destination: z.enum(["PROCESSING", "BRANCH"]),
    branchId: z.string().optional(),
    /** "productId|variantId" of the ready item made. */
    product: z.string().optional(),
    outputQuantity: z.string().trim().optional(),
    notes: optText(500),
  })
  .superRefine((v, ctx) => {
    if (v.destination === "BRANCH") {
      if (!v.branchId) ctx.addIssue({ code: "custom", path: ["branchId"], message: "Choose the branch that receives the ready stock." });
      if (!v.product) ctx.addIssue({ code: "custom", path: ["product"], message: "Choose the ready item (product) that is made." });
      if (!v.outputQuantity) ctx.addIssue({ code: "custom", path: ["outputQuantity"], message: "Enter the ready quantity received (it may be less than what was issued)." });
    }
    if (v.outputQuantity && !qtyText.safeParse(v.outputQuantity).success) ctx.addIssue({ code: "custom", path: ["outputQuantity"], message: "Ready quantity: enter a number like 180 or 12.5." });
  });

export type IssueInput = z.input<typeof issueSchema>;

/**
 * Takes raw stock out (e.g. 5 of 30 Mann) for processing or straight to a branch.
 * When a branch and product are given, the ready (output) quantity is added to that branch's stock.
 */
export async function issueRaw(actor: Actor, input: unknown): Promise<Result<{ id: string; number: string; duplicate?: boolean }>> {
  if (!can(actor, "purchase.manage")) return NO_PERM;
  const parsed = issueSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const v = parsed.data;
  const again = await db.rawIssue.findUnique({ where: { idempotencyKey: v.idempotencyKey } });
  if (again) return { ok: true, id: again.id, number: issueNo(again.number), duplicate: true };
  return run(async () => {
    const item = await db.rawItem.findUnique({ where: { id: v.itemId } });
    if (!item) return { ok: false, error: "Raw item not found." };
    if (!sameFamily(item.unit, v.unit)) return { ok: false, error: `${item.name} is kept by ${baseUnitOf(item.unit) === "KG" ? "weight" : "count"}.` };
    const at = parseWhen(v.issuedAt, "Issue date");
    const base = toBase(v.quantity, v.unit);
    let ready: MoveLine | null = null;
    let branchId: string | null = null;
    if (v.destination === "BRANCH") {
      const branch = await db.branch.findFirst({ where: { id: v.branchId, isActive: true } });
      if (!branch) return { ok: false, error: "This branch is not active." };
      branchId = branch.id;
      const [productId, variantId] = (v.product ?? "").split("|");
      const product = await db.product.findUnique({ where: { id: productId }, include: { variants: true } });
      if (!product) return { ok: false, error: "Ready item not found." };
      const variant = variantId ? product.variants.find((x) => x.id === variantId) : null;
      if (variantId && !variant) return { ok: false, error: `${product.name}: option not found.` };
      if (!variantId && product.variants.length > 0) return { ok: false, error: `${product.name}: choose the option (size / cut).` };
      const out = d(v.outputQuantity!);
      if (!product.allowDecimal && !out.isInteger()) return { ok: false, error: `${product.name} is counted in whole units.` };
      ready = { productId: product.id, variantId: variant?.id ?? null, quantity: out, name: variant ? `${product.name} — ${variant.name}` : product.name, unit: product.unit, unitLabel: product.unit === "CUSTOM" ? product.unitLabel : null };
    }
    try {
      const out = await db.$transaction(async (tx) => {
        const ri = await tx.rawIssue.create({
          data: {
            idempotencyKey: v.idempotencyKey,
            itemId: item.id,
            issuedAt: at,
            quantity: v.quantity,
            unit: v.unit,
            baseQuantity: base.toFixed(3),
            destination: v.destination,
            branchId,
            productId: ready?.productId ?? null,
            variantId: ready?.variantId ?? null,
            outputQuantity: ready ? d(ready.quantity).toFixed(3) : v.outputQuantity || null,
            notes: v.notes,
            createdById: actor.id,
          },
        });
        const label = v.destination === "BRANCH" ? `To branch as ${ready!.name}` : "To processing";
        await moveRaw(tx, item.id, base.negated(), { type: "ISSUE", actorId: actor.id, issueId: ri.id, reason: v.notes ? `${label} — ${v.notes}` : label });
        if (ready && branchId) await applyMovements(tx, { branchId, actorId: actor.id, type: "RAW_ISSUE", rawIssueId: ri.id, reason: `${issueNo(ri.number)} from ${item.name}` }, [ready]);
        await writeAudit({ actorId: actor.id, action: "raw.issue", entityType: "RawIssue", entityId: ri.id, branchId, metadata: { number: issueNo(ri.number), item: item.name, quantity: v.quantity, unit: v.unit, destination: v.destination, ready: ready ? { name: ready.name, quantity: d(ready.quantity).toFixed(3) } : null } }, tx);
        return ri;
      });
      return { ok: true, id: out.id, number: issueNo(out.number) };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        const ri = await db.rawIssue.findUnique({ where: { idempotencyKey: v.idempotencyKey } });
        if (ri) return { ok: true, id: ri.id, number: issueNo(ri.number), duplicate: true };
      }
      throw e;
    }
  });
}

/** Undoes an issue entered by mistake: raw stock comes back and any ready stock added to the branch is taken off. */
export async function cancelIssue(actor: Actor, id: string, reason: string): Promise<Result> {
  if (!can(actor, "purchase.manage")) return NO_PERM;
  const why = reason.trim().slice(0, 200);
  if (why.length < 3) return { ok: false, error: "Write why the issue is being cancelled." };
  return run(async () => {
    const ri = await db.rawIssue.findUnique({ where: { id }, include: { product: true } });
    if (!ri) return { ok: false, error: "Issue not found." };
    if (ri.cancelledAt) return { ok: false, error: "Already cancelled." };
    await db.$transaction(async (tx) => {
      const n = await tx.rawIssue.updateMany({ where: { id, cancelledAt: null }, data: { cancelledAt: new Date(), cancelReason: why } });
      if (n.count !== 1) throw new Refusal("Already cancelled.");
      await moveRaw(tx, ri.itemId, d(ri.baseQuantity.toString()), { type: "ISSUE_CANCEL", actorId: actor.id, issueId: id, reason: why });
      if (ri.branchId && ri.product && ri.outputQuantity) {
        const variant = ri.variantId ? await tx.productVariant.findUnique({ where: { id: ri.variantId } }) : null;
        await applyMovements(tx, { branchId: ri.branchId, actorId: actor.id, type: "RAW_ISSUE", rawIssueId: id, reason: `${issueNo(ri.number)} cancelled — ${why}` }, [
          { productId: ri.product.id, variantId: ri.variantId, quantity: d(ri.outputQuantity.toString()).negated(), name: variant ? `${ri.product.name} — ${variant.name}` : ri.product.name, unit: ri.product.unit, unitLabel: ri.product.unit === "CUSTOM" ? ri.product.unitLabel : null },
        ]);
      }
      await writeAudit({ actorId: actor.id, action: "raw.issue.cancel", entityType: "RawIssue", entityId: id, branchId: ri.branchId, metadata: { number: issueNo(ri.number), reason: why } }, tx);
    });
    return { ok: true };
  });
}

const adjustSchema = z.object({ direction: z.enum(["remove", "add"]), quantity: qtyText, unit: unitSchema, reason: z.string().trim().min(3, "Write the reason (e.g. spoiled, weighed again).").max(200) });

/** Correction after a physical count, spoilage or wastage. */
export async function adjustRaw(actor: Actor, itemId: string, input: unknown): Promise<Result> {
  if (!can(actor, "purchase.manage")) return NO_PERM;
  const parsed = adjustSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const a = parsed.data;
  return run(async () => {
    const item = await db.rawItem.findUnique({ where: { id: itemId } });
    if (!item) return { ok: false, error: "Item not found." };
    if (!sameFamily(item.unit, a.unit)) return { ok: false, error: `${item.name} is kept by ${baseUnitOf(item.unit) === "KG" ? "weight" : "count"}.` };
    const base = toBase(a.quantity, a.unit);
    await db.$transaction(async (tx) => {
      await moveRaw(tx, itemId, a.direction === "remove" ? base.negated() : base, { type: "ADJUSTMENT", actorId: actor.id, reason: a.reason });
      await writeAudit({ actorId: actor.id, action: "raw.adjust", entityType: "RawItem", entityId: itemId, metadata: { item: item.name, change: `${a.direction === "remove" ? "-" : "+"}${a.quantity} ${BULK_UNIT_SHORT[a.unit]}`, reason: a.reason } }, tx);
    });
    return { ok: true };
  });
}

export { itemSchema };
