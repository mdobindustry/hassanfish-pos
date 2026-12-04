import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { d, money } from "@/lib/calculations/money";
import { computeBill, settle, validQuantity } from "@/features/billing/calc";
import { priceBill } from "@/features/billing/price-bill";
import { getSettings } from "@/features/settings/queries";
import { applyMovements, type MoveLine } from "@/features/inventory/ledger";
import { PAYMENT_METHODS } from "@/lib/payment-methods";
import { customerSchema } from "@/features/delivery/schema";
import { collectAmount, PAY_MODE, PAY_MODES } from "@/features/delivery/fare";

/**
 * Admin corrections of a saved bill or delivery order.
 * - Existing lines keep their price; added items are priced like a new sale at that branch.
 * - Totals are recomputed; stock moves only by the difference (old quantity − new quantity), once.
 * - The version (edit count) must match: a double click or two admins editing at once cannot apply twice.
 * - Every edit is stored with the old and new values, the user, the time and the reason.
 */

export type EditResult = { ok: true; editNo: number } | { ok: false; error: string };

const lineSchema = z.object({
  itemId: z.string().min(1).nullable(),
  productId: z.string().min(1).nullable(),
  variantId: z.string().min(1).nullable(),
  quantity: z.string().trim().max(12),
  openPrice: z.string().trim().max(14).nullable().default(null),
});
const base = {
  version: z.number().int().min(0),
  reason: z.string().trim().min(3, "Write why the invoice is being changed.").max(300),
  lines: z.array(lineSchema).min(1, "An invoice needs at least one item.").max(200),
  discount: z
    .string()
    .trim()
    .regex(/^\d{1,9}(\.\d{1,2})?$/, "Discount must be an amount in rupees.")
    .default("0"),
};
export const saleEditSchema = z.object({
  ...base,
  payments: z
    .array(z.object({ method: z.enum(PAYMENT_METHODS), amount: z.string().trim().max(14), reference: z.string().trim().max(60).optional() }))
    .min(1)
    .max(10),
});
export const deliveryEditSchema = z.object({
  ...base,
  payMode: z.enum(PAY_MODES),
  cashReceived: z.boolean().default(false),
  customer: z.record(z.string(), z.unknown()),
});

type OldItem = { id: string; productId: string | null; variantId: string | null; name: string; nameUr: string | null; unit: Prisma.SaleItemCreateManySaleInput["unit"]; unitLabel: string | null; quantity: Prisma.Decimal; unitPrice: Prisma.Decimal };
type NewLine = { productId: string | null; variantId: string | null; name: string; nameUr: string | null; unit: OldItem["unit"]; unitLabel: string | null; quantity: string; unitPrice: string };

/** Existing lines (quantity changed or kept) + new items priced for the branch. */
async function buildLines(actor: Actor, branchId: string, old: OldItem[], input: z.infer<typeof lineSchema>[]): Promise<{ ok: true; lines: NewLine[] } | { ok: false; error: string }> {
  const seen = new Set<string>();
  const products = await db.product.findMany({ where: { id: { in: old.flatMap((o) => (o.productId ? [o.productId] : [])) } }, select: { id: true, allowDecimal: true } });
  const out: (NewLine | { pending: number })[] = [];
  const fresh: { productId: string; variantId: string | null; quantity: string; openPrice: string | null }[] = [];
  for (const l of input) {
    if (l.itemId) {
      const o = old.find((x) => x.id === l.itemId);
      if (!o || seen.has(o.id)) return { ok: false, error: "The invoice changed while you were editing. Reload and try again." };
      seen.add(o.id);
      const allowDecimal = products.find((p) => p.id === o.productId)?.allowDecimal ?? (o.unit === "KG" || o.unit === "GRAM" || !o.quantity.isInteger());
      const q = validQuantity(l.quantity, allowDecimal);
      if (!q) return { ok: false, error: `“${o.name}”: invalid quantity ${l.quantity}.` };
      out.push({ productId: o.productId, variantId: o.variantId, name: o.name, nameUr: o.nameUr, unit: o.unit, unitLabel: o.unitLabel, quantity: q, unitPrice: o.unitPrice.toFixed(2) });
    } else {
      if (!l.productId) return { ok: false, error: "Choose the item to add." };
      out.push({ pending: fresh.length });
      fresh.push({ productId: l.productId, variantId: l.variantId, quantity: l.quantity, openPrice: l.openPrice });
    }
  }
  let priced: NewLine[] = [];
  if (fresh.length) {
    const r = await priceBill(actor, branchId, fresh, null);
    if (!r.ok) return r;
    priced = r.lines;
  }
  return { ok: true, lines: out.map((x) => ("pending" in x ? priced[x.pending] : x)) };
}

/** Stock difference per item: + comes back to the branch (less sold), − goes out (more sold). */
function stockDelta(oldItems: { productId: string | null; variantId: string | null; quantity: Prisma.Decimal | string; name: string; unit: NewLine["unit"]; unitLabel: string | null }[], newItems: NewLine[]): MoveLine[] {
  const m = new Map<string, MoveLine & { q: Prisma.Decimal }>();
  const add = (l: (typeof oldItems)[number] | NewLine, sign: 1 | -1) => {
    if (!l.productId) return;
    const k = `${l.productId}|${l.variantId ?? ""}`;
    const cur = m.get(k) ?? { productId: l.productId, variantId: l.variantId, name: l.name, unit: l.unit, unitLabel: l.unitLabel, quantity: 0, q: d(0) };
    cur.q = cur.q.plus(d(l.quantity.toString()).times(sign));
    m.set(k, cur);
  };
  for (const o of oldItems) add(o, 1);
  for (const n of newItems) add(n, -1);
  return [...m.values()].filter((x) => !x.q.isZero()).map(({ q, ...x }) => ({ ...x, quantity: q }));
}

const itemsSnap = (items: { name: string; quantity: Prisma.Decimal | string; unitPrice: Prisma.Decimal | string; lineTotal?: Prisma.Decimal | string }[]) =>
  items.map((i) => ({ name: i.name, quantity: d(i.quantity.toString()).toFixed(3), unitPrice: d(i.unitPrice.toString()).toFixed(2), lineTotal: i.lineTotal !== undefined ? d(i.lineTotal.toString()).toFixed(2) : undefined }));

/** Edit an in-store bill: items, quantities, discount and payments. Not for cancelled bills or bills with returns. */
export async function editSale(actor: Actor, saleId: string, input: unknown): Promise<EditResult> {
  const parsed = saleEditSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid changes." };
  const e = parsed.data;
  const sale = await db.sale.findUnique({ where: { id: saleId }, include: { items: { orderBy: { sortOrder: "asc" } }, payments: true } });
  if (!sale) return { ok: false, error: "Invoice not found." };
  if (!can(actor, "sales.edit", { branchId: sale.branchId })) return { ok: false, error: "Only the admin can edit invoices." };
  if (sale.status !== "COMPLETED") return { ok: false, error: sale.status === "VOIDED" ? "This invoice is cancelled and cannot be edited." : "This invoice has returns. Use returns instead of editing it." };
  if (sale.editCount !== e.version) return { ok: false, error: "This invoice was changed by someone else. Reload and try again." };

  const built = await buildLines(actor, sale.branchId, sale.items, e.lines);
  if (!built.ok) return built;
  const settings = await getSettings();
  const totals = computeBill(built.lines, d(e.discount).greaterThan(0) ? { type: "AMOUNT", value: e.discount } : null, { taxPercent: settings.taxPercent, rounding: settings.rounding });
  if (d(e.discount).greaterThan(totals.subtotal)) return { ok: false, error: "The discount is more than the items." };
  const pay = settle(totals.grandTotal, e.payments);
  if (!pay.ok) return { ok: false, error: pay.reason };

  const before = {
    items: itemsSnap(sale.items),
    subtotal: sale.subtotal.toFixed(2),
    discount: sale.discountTotal.toFixed(2),
    tax: sale.taxTotal.toFixed(2),
    grandTotal: sale.grandTotal.toFixed(2),
    payments: sale.payments.map((p) => ({ method: p.method, amount: p.amount.toFixed(2) })),
    change: sale.changeDue.toFixed(2),
  };
  const after = {
    items: itemsSnap(built.lines.map((l, i) => ({ ...l, lineTotal: totals.lineTotals[i] }))),
    subtotal: totals.subtotal.toFixed(2),
    discount: totals.discount.toFixed(2),
    tax: totals.tax.toFixed(2),
    grandTotal: totals.grandTotal.toFixed(2),
    payments: e.payments.map((p) => ({ method: p.method, amount: money(p.amount).toFixed(2) })),
    change: pay.change.toFixed(2),
  };
  try {
    const editNo = await db.$transaction(async (tx) => {
      // Lock the bill; only one edit (or void/return) at a time, and only from the version the admin saw.
      const locked = await tx.$queryRaw<{ editCount: number; status: string }[]>`SELECT "editCount", "status"::text AS status FROM "Sale" WHERE "id" = ${saleId} FOR UPDATE`;
      if (!locked[0] || locked[0].editCount !== e.version || locked[0].status !== "COMPLETED") throw new Error("STALE");
      const no = e.version + 1;
      const edit = await tx.invoiceEdit.create({ data: { saleId, editNo: no, reason: e.reason, before, after, editedById: actor.id } });
      await tx.saleItem.deleteMany({ where: { saleId } });
      await tx.saleItem.createMany({ data: built.lines.map((l, i) => ({ ...l, saleId, lineTotal: totals.lineTotals[i].toFixed(2), sortOrder: i })) });
      await tx.payment.deleteMany({ where: { saleId } });
      await tx.payment.createMany({ data: e.payments.map((p) => ({ saleId, method: p.method, amount: money(p.amount).toFixed(2), reference: p.reference || null })) });
      await tx.sale.update({
        where: { id: saleId },
        data: {
          subtotal: totals.subtotal.toFixed(2),
          discountTotal: totals.discount.toFixed(2),
          taxTotal: totals.tax.toFixed(2),
          rounding: totals.rounding.toFixed(2),
          grandTotal: totals.grandTotal.toFixed(2),
          amountPaid: pay.paid.toFixed(2),
          changeDue: pay.change.toFixed(2),
          editCount: no,
          editedAt: new Date(),
        },
      });
      await applyMovements(tx, { branchId: sale.branchId, actorId: actor.id, type: "SALE_EDIT", editId: edit.id, reason: `Invoice ${sale.receiptNo} edited: ${e.reason}` }, stockDelta(sale.items, built.lines));
      await tx.auditLog.create({ data: { actorId: actor.id, action: "sale.edit", entityType: "Sale", entityId: saleId, branchId: sale.branchId, metadata: { receiptNo: sale.receiptNo, editNo: no, reason: e.reason, before: before.grandTotal, after: after.grandTotal } } });
      return no;
    });
    return { ok: true, editNo };
  } catch (err) {
    if (err instanceof Error && err.message === "STALE") return { ok: false, error: "This invoice was changed by someone else. Reload and try again." };
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { ok: false, error: "This invoice was changed by someone else. Reload and try again." };
    throw err;
  }
}

/** Edit a delivery order: items, customer, rider, pickup, payment mode and delivery fare. Not for cancelled orders. */
export async function editDeliveryOrder(actor: Actor, orderId: string, input: unknown): Promise<EditResult & { fieldErrors?: Record<string, string> }> {
  const parsed = deliveryEditSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid changes." };
  const e = parsed.data;
  const order = await db.deliveryOrder.findUnique({ where: { id: orderId }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  if (!order) return { ok: false, error: "Order not found." };
  if (!can(actor, "sales.edit", { branchId: order.branchId })) return { ok: false, error: "Only the admin can edit delivery orders." };
  if (order.status === "CANCELLED") return { ok: false, error: "This order is cancelled and cannot be edited." };
  if (order.editCount !== e.version) return { ok: false, error: "This order was changed by someone else. Reload and try again." };

  const mode = PAY_MODE[e.payMode];
  const cod = e.payMode === "COD";
  const status = cod ? (e.cashReceived ? "PAID" : "COLLECT") : "PAID";
  const cust = customerSchema.safeParse({ ...e.customer, paymentMethod: mode.method, paymentStatus: cod ? "COLLECT" : "PAID" });
  if (!cust.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of cust.error.issues) if (i.path[0]) fieldErrors[String(i.path[0])] ??= i.message;
    return { ok: false, error: "Please check the customer details.", fieldErrors };
  }
  const c = cust.data;
  const built = await buildLines(actor, order.branchId, order.items.map((i) => ({ ...i, unitPrice: i.unitPrice })), e.lines);
  if (!built.ok) return built;
  const settings = await getSettings();
  const totals = computeBill(built.lines, d(e.discount).greaterThan(0) ? { type: "AMOUNT", value: e.discount } : null, { taxPercent: settings.taxPercent, rounding: settings.rounding });
  if (d(e.discount).greaterThan(totals.subtotal)) return { ok: false, error: "The discount is more than the items." };
  const fare = money(c.deliveryFare);
  const collect = collectAmount(cod, totals.grandTotal, fare);

  const snapCustomer = (o: Record<string, unknown>) =>
    Object.fromEntries(["customerName", "customerPhone", "receiverPhone", "address", "locationUrl", "service", "serviceOther", "riderName", "riderPhone", "riderVehicle", "pickupAddress", "pickupLocationUrl", "note"].map((k) => [k, (o[k] as string | null) || null]));
  const before = {
    items: itemsSnap(order.items),
    discount: order.discountTotal.toFixed(2),
    grandTotal: order.grandTotal.toFixed(2),
    payment: { method: order.paymentMethod, status: order.paymentStatus, cashOnDelivery: order.cashOnDelivery },
    deliveryFare: order.deliveryFare.toFixed(2),
    collectAmount: order.collectAmount.toFixed(2),
    ...snapCustomer(order as unknown as Record<string, unknown>),
  };
  const data = {
    customerName: c.customerName,
    customerPhone: c.customerPhone,
    receiverPhone: c.receiverPhone || null,
    address: c.address,
    locationUrl: c.locationUrl || null,
    service: c.service,
    serviceOther: c.service === "OTHER" ? c.serviceOther : null,
    riderName: c.riderName || null,
    riderPhone: c.riderPhone || null,
    riderVehicle: c.riderVehicle ? c.riderVehicle.toUpperCase() : null,
    pickupAddress: c.pickupAddress || null,
    pickupLocationUrl: c.pickupLocationUrl || null,
    note: c.note || null,
  };
  const after = {
    items: itemsSnap(built.lines.map((l, i) => ({ ...l, lineTotal: totals.lineTotals[i] }))),
    discount: totals.discount.toFixed(2),
    grandTotal: totals.grandTotal.toFixed(2),
    payment: { method: mode.method, status, cashOnDelivery: cod },
    deliveryFare: fare.toFixed(2),
    collectAmount: collect.toFixed(2),
    ...snapCustomer(data),
  };
  try {
    const editNo = await db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ editCount: number; status: string }[]>`SELECT "editCount", "status"::text AS status FROM "DeliveryOrder" WHERE "id" = ${orderId} FOR UPDATE`;
      if (!locked[0] || locked[0].editCount !== e.version || locked[0].status === "CANCELLED") throw new Error("STALE");
      const no = e.version + 1;
      const edit = await tx.invoiceEdit.create({ data: { deliveryOrderId: orderId, editNo: no, reason: e.reason, before, after, editedById: actor.id } });
      await tx.deliveryOrderItem.deleteMany({ where: { orderId } });
      await tx.deliveryOrderItem.createMany({ data: built.lines.map((l, i) => ({ orderId, productId: l.productId, variantId: l.variantId, name: l.name, nameUr: l.nameUr, unit: l.unit, unitLabel: l.unitLabel, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: totals.lineTotals[i].toFixed(2), sortOrder: i })) });
      await tx.deliveryOrder.update({
        where: { id: orderId },
        data: {
          ...data,
          paymentMethod: mode.method,
          paymentStatus: status,
          cashOnDelivery: cod,
          paidAt: status === "PAID" ? (order.paidAt ?? new Date()) : null,
          subtotal: totals.subtotal.toFixed(2),
          discountTotal: totals.discount.toFixed(2),
          taxTotal: totals.tax.toFixed(2),
          rounding: totals.rounding.toFixed(2),
          grandTotal: totals.grandTotal.toFixed(2),
          deliveryFare: fare.toFixed(2),
          collectAmount: collect.toFixed(2),
          editCount: no,
          editedAt: new Date(),
        },
      });
      await applyMovements(tx, { branchId: order.branchId, actorId: actor.id, type: "DELIVERY_EDIT", editId: edit.id, reason: `Delivery ${order.orderNo} edited: ${e.reason}` }, stockDelta(order.items, built.lines));
      await tx.auditLog.create({ data: { actorId: actor.id, action: "delivery.edit", entityType: "DeliveryOrder", entityId: orderId, branchId: order.branchId, metadata: { orderNo: order.orderNo, editNo: no, reason: e.reason, before: before.grandTotal, after: after.grandTotal } } });
      return no;
    });
    return { ok: true, editNo };
  } catch (err) {
    if (err instanceof Error && err.message === "STALE") return { ok: false, error: "This order was changed by someone else. Reload and try again." };
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { ok: false, error: "This order was changed by someone else. Reload and try again." };
    throw err;
  }
}
