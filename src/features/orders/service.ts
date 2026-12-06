import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { priceBill } from "@/features/billing/price-bill";

/** Order taker → cashier. A ticket holds the chosen items and customer details; it moves no stock and no money. */
export const ticketSchema = z.object({
  idempotencyKey: z.string().uuid(),
  kind: z.enum(["IN_STORE", "DELIVERY"]),
  lines: z
    .array(z.object({ productId: z.string().min(1), variantId: z.string().nullable(), quantity: z.string().max(12), openPrice: z.string().max(14).nullable() }))
    .min(1, "Add at least one item.")
    .max(200),
  customerName: z.string().trim().max(80).optional(),
  customerPhone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(300).optional(),
  note: z.string().trim().max(200).optional(),
});

export type TicketLine = { productId: string; variantId: string | null; quantity: string; openPrice: string | null; name: string; unitLabel: string | null; price: string };
export type TicketView = {
  id: string;
  number: number;
  kind: "IN_STORE" | "DELIVERY";
  status: "OPEN" | "BILLED" | "CANCELLED";
  customerName: string | null;
  customerPhone: string | null;
  address: string | null;
  note: string | null;
  lines: TicketLine[];
  itemCount: number;
  estimatedTotal: string;
  createdBy: string;
  createdById: string;
  createdAt: string;
  billedRef: string | null;
};

type Row = Prisma.OrderTicketGetPayload<{ include: { createdBy: { select: { name: true } } } }>;
const view = (t: Row, billedRef: string | null = null): TicketView => ({
  id: t.id,
  number: t.number,
  kind: t.kind,
  status: t.status,
  customerName: t.customerName,
  customerPhone: t.customerPhone,
  address: t.address,
  note: t.note,
  lines: t.lines as unknown as TicketLine[],
  itemCount: t.itemCount,
  estimatedTotal: t.estimatedTotal.toFixed(2),
  createdBy: t.createdBy.name,
  createdById: t.createdById,
  createdAt: t.createdAt.toISOString(),
  billedRef,
});

export type TicketResult = { ok: true; ticket: TicketView } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function createTicket(actor: Actor, branchId: string, input: unknown): Promise<TicketResult> {
  const parsed = ticketSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid order." };
  const t = parsed.data;
  if (!can(actor, "order.take", { branchId })) return { ok: false, error: "You cannot take orders for this branch." };
  if (t.kind === "DELIVERY") {
    const fieldErrors: Record<string, string> = {};
    if (!t.customerName || t.customerName.length < 2) fieldErrors.customerName = "Enter the customer's name";
    if (!t.customerPhone || !/^[+\d][\d\s-]{6,}$/.test(t.customerPhone)) fieldErrors.customerPhone = "Enter a phone number";
    if (!t.address || t.address.length < 5) fieldErrors.address = "Enter the delivery address";
    if (Object.keys(fieldErrors).length) return { ok: false, error: "Please fill in the customer details.", fieldErrors };
  }
  const existing = await db.orderTicket.findUnique({ where: { idempotencyKey: t.idempotencyKey }, include: { createdBy: { select: { name: true } } } });
  if (existing) {
    if (existing.createdById !== actor.id || existing.branchId !== branchId) return { ok: false, error: "This order reference belongs to another device. Start a new order." };
    return { ok: true, ticket: view(existing) };
  }
  // Same pricing as the till (estimate only: the cashier's bill is priced again when it is billed).
  const priced = await priceBill(actor, branchId, t.lines, null);
  if (!priced.ok) return { ok: false, error: priced.error };
  const lines: TicketLine[] = priced.lines.map((l, i) => ({
    productId: l.productId,
    variantId: l.variantId,
    quantity: l.quantity,
    openPrice: t.lines[i].openPrice,
    name: l.name,
    unitLabel: l.unitLabel ?? unitShort(l.unit),
    price: l.unitPrice,
  }));
  try {
    const row = await db.$transaction(async (tx) => {
      const r = await tx.orderTicket.create({
        data: {
          idempotencyKey: t.idempotencyKey,
          branchId,
          createdById: actor.id,
          kind: t.kind,
          customerName: t.customerName || null,
          customerPhone: t.customerPhone || null,
          address: t.address || null,
          note: t.note || null,
          lines: lines as unknown as Prisma.InputJsonValue,
          itemCount: lines.length,
          estimatedTotal: priced.totals.grandTotal.toFixed(2),
        },
        include: { createdBy: { select: { name: true } } },
      });
      await tx.auditLog.create({ data: { actorId: actor.id, action: "ticket.create", entityType: "OrderTicket", entityId: r.id, branchId, metadata: { number: r.number, kind: t.kind, total: r.estimatedTotal.toFixed(2), lines: lines.length } } });
      return r;
    });
    return { ok: true, ticket: view(row) };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const r = await db.orderTicket.findUnique({ where: { idempotencyKey: t.idempotencyKey }, include: { createdBy: { select: { name: true } } } });
      if (r && r.createdById === actor.id) return { ok: true, ticket: view(r) };
    }
    throw e;
  }
}

const UNIT_SHORT: Record<string, string> = { KG: "kg", GRAM: "g", PIECE: "pc", PACKET: "pkt", BOX: "box", DOZEN: "dozen", CUSTOM: "" };
const unitShort = (u: string) => UNIT_SHORT[u] ?? "";

/** Waiting orders of a branch (cashier queue). */
export async function openTickets(actor: Actor, branchId: string): Promise<TicketView[]> {
  if (!can(actor, "pos.sell", { branchId })) return [];
  const rows = await db.orderTicket.findMany({ where: { branchId, status: "OPEN" }, orderBy: { createdAt: "asc" }, take: 100, include: { createdBy: { select: { name: true } } } });
  return rows.map((r) => view(r));
}

/** The order taker's own recent orders (today and yesterday), with what happened to them. */
export async function myTickets(actor: Actor, branchId: string): Promise<TicketView[]> {
  const since = new Date(Date.now() - 36 * 3600_000);
  const rows = await db.orderTicket.findMany({
    where: { branchId, createdById: actor.id, createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { createdBy: { select: { name: true } } },
  });
  const saleIds = rows.flatMap((r) => (r.saleId ? [r.saleId] : []));
  const orderIds = rows.flatMap((r) => (r.deliveryOrderId ? [r.deliveryOrderId] : []));
  const [sales, orders] = await Promise.all([
    saleIds.length ? db.sale.findMany({ where: { id: { in: saleIds } }, select: { id: true, receiptNo: true } }) : [],
    orderIds.length ? db.deliveryOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, orderNo: true } }) : [],
  ]);
  const ref = new Map<string, string>([...sales.map((s) => [s.id, s.receiptNo] as const), ...orders.map((o) => [o.id, o.orderNo] as const)]);
  return rows.map((r) => view(r, (r.saleId && ref.get(r.saleId)) || (r.deliveryOrderId && ref.get(r.deliveryOrderId)) || null));
}

export async function getTicket(actor: Actor, id: string): Promise<TicketView | null> {
  const r = await db.orderTicket.findUnique({ where: { id }, include: { createdBy: { select: { name: true } } } });
  if (!r) return null;
  if (r.createdById !== actor.id && !can(actor, "pos.sell", { branchId: r.branchId })) return null;
  return view(r);
}

/** The creator (while it is still open) or a cashier of the branch can cancel a waiting order. */
export async function cancelTicket(actor: Actor, id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await db.orderTicket.findUnique({ where: { id } });
  if (!r) return { ok: false, error: "Order not found." };
  const own = r.createdById === actor.id && can(actor, "order.take", { branchId: r.branchId });
  if (!own && !can(actor, "pos.sell", { branchId: r.branchId })) return { ok: false, error: "Not allowed." };
  const n = await db.orderTicket.updateMany({ where: { id, status: "OPEN" }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: actor.id } });
  if (n.count === 0) return { ok: false, error: "This order was already billed or cancelled." };
  await db.auditLog.create({ data: { actorId: actor.id, action: "ticket.cancel", entityType: "OrderTicket", entityId: id, branchId: r.branchId, metadata: { number: r.number } } });
  return { ok: true };
}

/**
 * Inside the sale / delivery transaction: marks the waiting order as billed. Only one bill can take an
 * order (two cashiers opening the same order: the second gets an error and nothing is saved).
 */
export async function claimTicket(tx: Prisma.TransactionClient, ticketId: string, branchId: string, actorId: string, link: { saleId: string } | { deliveryOrderId: string }) {
  const n = await tx.orderTicket.updateMany({ where: { id: ticketId, branchId, status: "OPEN" }, data: { status: "BILLED", billedAt: new Date(), billedById: actorId, ...link } });
  if (n.count === 0) throw new Error("TICKET_TAKEN");
}
