import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { d } from "@/lib/calculations/money";
import { priceBill } from "@/features/billing/price-bill";
import { applyMovements, soldLines } from "@/features/inventory/ledger";
import { collectAmount } from "./fare";
import { claimTicket } from "@/features/orders/service";
import { createDeliverySchema, DELIVERY_STATUS, PAY_STATUS, locationUrl } from "./schema";

export type DeliveryResult = { ok: true; order: { id: string; orderNo: string; grandTotal: string; deliveryFare: string; collectAmount: string; duplicate?: boolean } } | { ok: false; error: string; pricesChanged?: boolean; fieldErrors?: Record<string, string> };

/** Issues LHR-D00001…; same row lock as receipt numbers, so concurrent orders never share a number. */
async function nextDeliveryNo(tx: Prisma.TransactionClient, branchId: string) {
  const rows = await tx.$queryRaw<{ code: string; deliveryCounter: number }[]>`
    UPDATE "Branch" SET "deliveryCounter" = "deliveryCounter" + 1, "updatedAt" = now()
    WHERE "id" = ${branchId} AND "isActive" = true
    RETURNING "code", "deliveryCounter"`;
  if (!rows[0]) throw new Error("BRANCH_NOT_ACTIVE");
  return `${rows[0].code}-D${String(Number(rows[0].deliveryCounter)).padStart(5, "0")}`;
}

/**
 * Saves a delivery order. Prices are recomputed exactly like a till sale; the same idempotency key
 * returns the existing order (double taps / retries never create a second one).
 */
export async function createDeliveryOrder(actor: Actor, branchId: string, input: unknown, opts: { offlineAt?: Date } = {}): Promise<DeliveryResult> {
  const parsed = createDeliverySchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) if (i.path[0] === "customer" && i.path[1]) fieldErrors[String(i.path[1])] ??= i.message;
    return { ok: false, error: Object.keys(fieldErrors).length ? "Please check the customer details." : (parsed.error.issues[0]?.message ?? "Invalid order."), fieldErrors };
  }
  const o = parsed.data;
  if (!can(actor, "delivery.create", { branchId })) return { ok: false, error: "You cannot take delivery orders for this branch." };

  const existing = await db.deliveryOrder.findUnique({ where: { idempotencyKey: o.idempotencyKey } });
  if (existing) {
    if (existing.createdById !== actor.id || existing.branchId !== branchId) return { ok: false, error: "This order reference belongs to another till. Start a new order." };
    return { ok: true, order: { id: existing.id, orderNo: existing.orderNo, grandTotal: existing.grandTotal.toFixed(2), deliveryFare: existing.deliveryFare.toFixed(2), collectAmount: existing.collectAmount.toFixed(2), duplicate: true } };
  }

  const priced = await priceBill(actor, branchId, o.lines, o.discount, { newSale: !opts.offlineAt });
  if (!priced.ok) return { ok: false, error: priced.error };
  const { lines, totals } = priced;
  if (o.expectedTotal !== undefined && !d(o.expectedTotal).equals(totals.grandTotal)) {
    return { ok: false, pricesChanged: true, error: `Prices were updated while this order was open. New total: Rs ${totals.grandTotal.toFixed(2)}. Check the order and save again.` };
  }
  const c = o.customer;
  const cod = c.paymentStatus === "COLLECT";
  const fare = d(c.deliveryFare);
  const collect = collectAmount(cod, totals.grandTotal, fare);
  try {
    const order = await db.$transaction(async (tx) => {
      const orderNo = await nextDeliveryNo(tx, branchId);
      const row = await tx.deliveryOrder.create({
        data: {
          orderNo,
          idempotencyKey: o.idempotencyKey,
          branchId,
          createdById: actor.id,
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
          // Cash on delivery is always cash; for advance payments the method says how the order was paid.
          paymentMethod: cod ? "CASH" : c.paymentMethod,
          paymentStatus: c.paymentStatus,
          cashOnDelivery: cod,
          deliveryFare: fare.toFixed(2),
          collectAmount: collect.toFixed(2),
          paidAt: c.paymentStatus === "PAID" ? (opts.offlineAt ?? new Date()) : null,
          // Taken offline: keep the time the order was really taken.
          ...(opts.offlineAt && { createdAt: opts.offlineAt }),
          note: c.note || null,
          subtotal: totals.subtotal.toFixed(2),
          discountTotal: totals.discount.toFixed(2),
          taxTotal: totals.tax.toFixed(2),
          rounding: totals.rounding.toFixed(2),
          grandTotal: totals.grandTotal.toFixed(2),
          items: { createMany: { data: lines.map((l, i) => ({ ...l, lineTotal: totals.lineTotals[i].toFixed(2), sortOrder: i })) } },
        },
      });
      await applyMovements(tx, { branchId, actorId: actor.id, type: "DELIVERY", deliveryOrderId: row.id, at: opts.offlineAt }, soldLines(lines, -1));
      if (o.ticketId) await claimTicket(tx, o.ticketId, branchId, actor.id, { deliveryOrderId: row.id });
      await tx.auditLog.create({
        data: { actorId: actor.id, action: "delivery.create", entityType: "DeliveryOrder", entityId: row.id, branchId, metadata: { orderNo, total: row.grandTotal.toFixed(2), deliveryFare: fare.toFixed(2), collect: collect.toFixed(2), service: c.service, paymentStatus: c.paymentStatus, ...(opts.offlineAt && { takenOfflineAt: opts.offlineAt.toISOString() }) } },
      });
      return row;
    });
    return { ok: true, order: { id: order.id, orderNo: order.orderNo, grandTotal: order.grandTotal.toFixed(2), deliveryFare: order.deliveryFare.toFixed(2), collectAmount: order.collectAmount.toFixed(2) } };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const row = await db.deliveryOrder.findUnique({ where: { idempotencyKey: o.idempotencyKey } });
      if (row && row.createdById === actor.id) return { ok: true, order: { id: row.id, orderNo: row.orderNo, grandTotal: row.grandTotal.toFixed(2), deliveryFare: row.deliveryFare.toFixed(2), collectAmount: row.collectAmount.toFixed(2), duplicate: true } };
    }
    if (e instanceof Error && e.message === "BRANCH_NOT_ACTIVE") return { ok: false, error: "This branch is not active." };
    if (e instanceof Error && e.message === "TICKET_TAKEN") return { ok: false, error: "This order was already billed (or cancelled) on another till. Nothing was saved." };
    throw e;
  }
}

type Update = Partial<{ status: (typeof DELIVERY_STATUS)[number]; paymentStatus: (typeof PAY_STATUS)[number]; riderName: string; riderPhone: string; riderVehicle: string; service: string; serviceOther: string }>;

/** Status / payment / rider changes on an existing order (items and amounts never change). */
export async function updateDeliveryOrder(actor: Actor, id: string, patch: Update): Promise<{ ok: true } | { ok: false; error: string }> {
  const order = await db.deliveryOrder.findUnique({ where: { id } });
  if (!order) return { ok: false, error: "Order not found." };
  if (!can(actor, "delivery.update", { branchId: order.branchId })) return { ok: false, error: "Not allowed for this branch." };
  const data: Prisma.DeliveryOrderUpdateInput = {};
  const now = new Date();
  if (patch.status && patch.status !== order.status) {
    if (!DELIVERY_STATUS.includes(patch.status)) return { ok: false, error: "Unknown status." };
    if (order.status === "CANCELLED" || order.status === "DELIVERED") return { ok: false, error: `The order is already ${order.status.toLowerCase()}.` };
    data.status = patch.status;
    if (patch.status === "DISPATCHED") data.dispatchedAt = now;
    if (patch.status === "DELIVERED") data.deliveredAt = now;
    if (patch.status === "CANCELLED") data.cancelledAt = now;
  }
  if (patch.paymentStatus && patch.paymentStatus !== order.paymentStatus) {
    if (!PAY_STATUS.includes(patch.paymentStatus)) return { ok: false, error: "Unknown payment status." };
    // Paid in advance: the products are paid, so the order cannot be turned into cash on delivery (no double charge).
    if (!order.cashOnDelivery && order.paymentStatus === "PAID") return { ok: false, error: "This order was paid in advance. Its payment cannot be changed." };
    if (!order.cashOnDelivery && patch.paymentStatus === "COLLECT") return { ok: false, error: "Only cash-on-delivery orders can be collected by the rider." };
    if (order.cashOnDelivery && patch.paymentStatus === "UNPAID") return { ok: false, error: "Choose “Rider to collect” or “Cash received”." };
    data.paymentStatus = patch.paymentStatus;
    data.paidAt = patch.paymentStatus === "PAID" ? now : null;
  }
  const phoneRe = /^\+?[0-9][0-9\s-]{6,19}$/;
  if (patch.riderName !== undefined) data.riderName = patch.riderName.trim().slice(0, 60) || null;
  if (patch.riderPhone !== undefined) {
    const v = patch.riderPhone.trim();
    if (v && !phoneRe.test(v)) return { ok: false, error: "Rider phone looks wrong." };
    data.riderPhone = v || null;
  }
  if (patch.riderVehicle !== undefined) data.riderVehicle = patch.riderVehicle.trim().toUpperCase().slice(0, 20) || null;
  if (patch.service !== undefined) {
    if (!["INDRIVE", "BYKEA", "YANGO", "OTHER"].includes(patch.service)) return { ok: false, error: "Unknown service." };
    data.service = patch.service as "INDRIVE";
    data.serviceOther = patch.service === "OTHER" ? (patch.serviceOther ?? "").trim().slice(0, 40) || "Other" : null;
  }
  if (Object.keys(data).length === 0) return { ok: true };
  const changed = await db.$transaction(async (tx) => {
    // Only if nobody changed the status meanwhile (a cancellation returns the stock exactly once).
    const res = await tx.deliveryOrder.updateMany({ where: { id, status: order.status }, data: data as Prisma.DeliveryOrderUpdateManyMutationInput });
    if (res.count === 0) return false;
    if (data.status === "CANCELLED") {
      const items = await tx.deliveryOrderItem.findMany({ where: { orderId: id } });
      await applyMovements(tx, { branchId: order.branchId, actorId: actor.id, type: "DELIVERY_CANCEL", deliveryOrderId: id, reason: "Delivery order cancelled" }, soldLines(items, 1));
    }
    await tx.auditLog.create({ data: { actorId: actor.id, action: "delivery.update", entityType: "DeliveryOrder", entityId: id, branchId: order.branchId, metadata: JSON.parse(JSON.stringify(patch)) } });
    return true;
  });
  if (!changed) return { ok: false, error: "The order was changed by someone else. Reload and try again." };
  return { ok: true };
}

/** Saves the shop's pickup location link for riders. */
export async function setPickupLocation(actor: Actor, branchId: string, url: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!can(actor, "branch.location", { branchId })) return { ok: false, error: "Only the branch manager or owner can change the shop location." };
  const parsed = locationUrl.safeParse(url);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid link" };
  await db.$transaction(async (tx) => {
    await tx.branch.update({ where: { id: branchId }, data: { pickupLocationUrl: parsed.data || null } });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "branch.pickup_location", entityType: "Branch", entityId: branchId, branchId } });
  });
  return { ok: true };
}
