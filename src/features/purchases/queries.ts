import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { d } from "@/lib/calculations/money";
import { fromBase, toBase, type BulkUnitKey } from "./units";

export type RawItemSummary = {
  id: string;
  name: string;
  unit: BulkUnitKey;
  isActive: boolean;
  /** All amounts in the base unit (kg / pcs). */
  purchased: string;
  returned: string;
  issued: string;
  available: string;
  adjusted: string;
  totalCost: string;
  purchases: number;
  /** Cost per display unit (e.g. per Mann), from net quantity and net cost. */
  averageRate: string | null;
  lastPurchase: Date | null;
};

/** Every raw item with its totals. Computed with a few grouped queries (no per-item loops). */
export async function rawItemSummaries(opts: { includeInactive?: boolean; itemId?: string } = {}): Promise<RawItemSummary[]> {
  const where: Prisma.RawItemWhereInput = { ...(opts.itemId ? { id: opts.itemId } : !opts.includeInactive && { isActive: true }) };
  const items = await db.rawItem.findMany({ where, orderBy: { name: "asc" } });
  if (items.length === 0) return [];
  const ids = items.map((i) => i.id);
  const [purchases, issues, adjust] = await Promise.all([
    db.bulkPurchase.findMany({ where: { itemId: { in: ids }, voidedAt: null }, select: { itemId: true, baseQuantity: true, returnedQty: true, unit: true, grandTotal: true, returnedAmount: true, purchasedAt: true } }),
    db.rawIssue.groupBy({ by: ["itemId"], where: { itemId: { in: ids }, cancelledAt: null }, _sum: { baseQuantity: true } }),
    db.rawMovement.groupBy({ by: ["itemId"], where: { itemId: { in: ids }, type: "ADJUSTMENT" }, _sum: { quantity: true } }),
  ]);
  return items.map((it) => {
    const mine = purchases.filter((p) => p.itemId === it.id);
    let bought = d(0);
    let back = d(0);
    let cost = d(0);
    let last: Date | null = null;
    for (const p of mine) {
      bought = bought.plus(p.baseQuantity.toString());
      back = back.plus(toBase(p.returnedQty.toString(), p.unit));
      cost = cost.plus(p.grandTotal.toString()).minus(p.returnedAmount.toString());
      if (!last || p.purchasedAt > last) last = p.purchasedAt;
    }
    const net = bought.minus(back);
    const shownNet = fromBase(net, it.unit);
    return {
      id: it.id,
      name: it.name,
      unit: it.unit,
      isActive: it.isActive,
      purchased: bought.toFixed(3),
      returned: back.toFixed(3),
      issued: d(issues.find((x) => x.itemId === it.id)?._sum.baseQuantity?.toString() ?? 0).toFixed(3),
      adjusted: d(adjust.find((x) => x.itemId === it.id)?._sum.quantity?.toString() ?? 0).toFixed(3),
      available: it.quantity.toString(),
      totalCost: cost.toFixed(2),
      purchases: mine.length,
      averageRate: shownNet.greaterThan(0) ? cost.dividedBy(shownNet).toDecimalPlaces(2).toFixed(2) : null,
      lastPurchase: last,
    };
  });
}

export type PurchaseFilter = { q?: string; itemId?: string; supplier?: string; from?: Date; to?: Date; status?: "active" | "voided" | "all"; page: number };

export function purchaseWhere(f: Omit<PurchaseFilter, "page">): Prisma.BulkPurchaseWhereInput {
  const n = f.q?.replace(/^bp-?/i, "");
  const num = n && /^\d{1,9}$/.test(n) ? Number(n) : null;
  return {
    ...(f.status === "voided" ? { voidedAt: { not: null } } : f.status === "all" ? {} : { voidedAt: null }),
    ...(f.itemId && { itemId: f.itemId }),
    ...(f.supplier && { supplier: { contains: f.supplier, mode: "insensitive" } }),
    ...((f.from || f.to) && { purchasedAt: { ...(f.from && { gte: f.from }), ...(f.to && { lt: f.to }) } }),
    ...(f.q && {
      OR: [
        ...(num ? [{ number: num }] : []),
        { item: { name: { contains: f.q, mode: "insensitive" as const } } },
        { supplier: { contains: f.q, mode: "insensitive" as const } },
        { notes: { contains: f.q, mode: "insensitive" as const } },
      ],
    }),
  };
}

const purchaseInclude = { item: { select: { id: true, name: true, unit: true } }, createdBy: { select: { name: true } } } satisfies Prisma.BulkPurchaseInclude;

export async function listPurchases(f: PurchaseFilter, pageSize = 30) {
  const where = purchaseWhere(f);
  const [rows, total, sums] = await Promise.all([
    db.bulkPurchase.findMany({ where, include: purchaseInclude, orderBy: [{ purchasedAt: "desc" }, { number: "desc" }], skip: (f.page - 1) * pageSize, take: pageSize }),
    db.bulkPurchase.count({ where }),
    db.bulkPurchase.aggregate({ where: { ...where, voidedAt: null }, _sum: { subtotal: true, expenses: true, grandTotal: true, returnedAmount: true } }),
  ]);
  return {
    rows,
    total,
    pageSize,
    totals: {
      subtotal: d(sums._sum.subtotal?.toString()).toFixed(2),
      expenses: d(sums._sum.expenses?.toString()).toFixed(2),
      grandTotal: d(sums._sum.grandTotal?.toString()).toFixed(2),
      returned: d(sums._sum.returnedAmount?.toString()).toFixed(2),
      net: d(sums._sum.grandTotal?.toString()).minus(d(sums._sum.returnedAmount?.toString())).toFixed(2),
    },
  };
}

/** Everything in a period for the printable report (capped so a huge range stays printable). */
export async function purchasesForReport(f: Omit<PurchaseFilter, "page">, cap = 2000) {
  const where = purchaseWhere(f);
  const [rows, count] = await Promise.all([db.bulkPurchase.findMany({ where, include: purchaseInclude, orderBy: [{ purchasedAt: "asc" }, { number: "asc" }], take: cap }), db.bulkPurchase.count({ where })]);
  return { rows, count, capped: count > rows.length };
}

export type IssueFilter = { q?: string; itemId?: string; from?: Date; to?: Date; page: number };

export function issueWhere(f: Omit<IssueFilter, "page">): Prisma.RawIssueWhereInput {
  const n = f.q?.replace(/^ri-?/i, "");
  const num = n && /^\d{1,9}$/.test(n) ? Number(n) : null;
  return {
    ...(f.itemId && { itemId: f.itemId }),
    ...((f.from || f.to) && { issuedAt: { ...(f.from && { gte: f.from }), ...(f.to && { lt: f.to }) } }),
    ...(f.q && { OR: [...(num ? [{ number: num }] : []), { item: { name: { contains: f.q, mode: "insensitive" as const } } }, { notes: { contains: f.q, mode: "insensitive" as const } }] }),
  };
}

const issueInclude = {
  item: { select: { id: true, name: true, unit: true } },
  branch: { select: { name: true, code: true } },
  product: { select: { name: true, unit: true, unitLabel: true, variants: { select: { id: true, name: true } } } },
  createdBy: { select: { name: true } },
} satisfies Prisma.RawIssueInclude;

export async function listIssues(f: IssueFilter, pageSize = 30) {
  const where = issueWhere(f);
  const [rows, total] = await Promise.all([db.rawIssue.findMany({ where, include: issueInclude, orderBy: [{ issuedAt: "desc" }, { number: "desc" }], skip: (f.page - 1) * pageSize, take: pageSize }), db.rawIssue.count({ where })]);
  return { rows, total, pageSize };
}

export async function issuesForReport(f: Omit<IssueFilter, "page">, cap = 2000) {
  return db.rawIssue.findMany({ where: { ...issueWhere(f), cancelledAt: null }, include: issueInclude, orderBy: [{ issuedAt: "asc" }], take: cap });
}

export async function getPurchase(id: string) {
  return db.bulkPurchase.findUnique({
    where: { id },
    include: { ...purchaseInclude, movements: { orderBy: { createdAt: "asc" }, include: { createdBy: { select: { name: true } } } } },
  });
}

export async function getIssue(id: string) {
  return db.rawIssue.findUnique({ where: { id }, include: { ...issueInclude, movements: { orderBy: { createdAt: "asc" }, include: { createdBy: { select: { name: true } } } } } });
}

export async function itemMovements(itemId: string, page: number, pageSize = 50) {
  const where = { itemId };
  const [rows, total] = await Promise.all([
    db.rawMovement.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { createdBy: { select: { name: true } }, purchase: { select: { id: true, number: true } }, issue: { select: { id: true, number: true } } },
    }),
    db.rawMovement.count({ where }),
  ]);
  return { rows, total, pageSize };
}

export async function entityAudit(entityType: string, entityId: string) {
  return db.auditLog.findMany({ where: { entityType, entityId }, orderBy: { createdAt: "asc" }, include: { actor: { select: { name: true } } }, take: 100 });
}

export const RAW_MOVE_LABEL: Record<string, string> = {
  PURCHASE: "Purchased",
  PURCHASE_EDIT: "Purchase corrected",
  PURCHASE_RETURN: "Returned to supplier",
  PURCHASE_VOID: "Purchase cancelled",
  ISSUE: "Issued",
  ISSUE_CANCEL: "Issue cancelled",
  ADJUSTMENT: "Correction / wastage",
};
export const RAW_MOVE_TONE: Record<string, "green" | "gray" | "amber" | "red" | "blue"> = {
  PURCHASE: "green",
  PURCHASE_EDIT: "gray",
  PURCHASE_RETURN: "amber",
  PURCHASE_VOID: "red",
  ISSUE: "blue",
  ISSUE_CANCEL: "amber",
  ADJUSTMENT: "gray",
};

export const DESTINATION_LABEL: Record<string, string> = { PROCESSING: "Processing / cleaning", BRANCH: "Ready stock at a branch" };
