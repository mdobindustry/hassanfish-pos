import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import type { UnitKey } from "@/features/catalog/schema";

export type StockItem = { key: string; productId: string; variantId: string | null; name: string; code: string; category: string; unit: UnitKey; unitLabel: string | null; allowDecimal: boolean };

/** Everything that can be stocked: products without options, and each option of the others. */
export async function stockItems(): Promise<StockItem[]> {
  const products = await db.product.findMany({
    where: { isActive: true, archivedAt: null },
    include: { category: { select: { name: true, sortOrder: true } }, variants: { where: { isActive: true }, orderBy: { sortOrder: "asc" } } },
    orderBy: [{ name: "asc" }],
  });
  const out: StockItem[] = [];
  for (const p of products) {
    const base = { productId: p.id, code: p.code, category: p.category?.name ?? "Uncategorised", unit: p.unit, unitLabel: p.unitLabel, allowDecimal: p.allowDecimal };
    if (p.variants.length === 0) out.push({ ...base, key: `${p.id}|`, variantId: null, name: p.name });
    else for (const v of p.variants) out.push({ ...base, key: `${p.id}|${v.id}`, variantId: v.id, name: `${p.name} — ${v.name}` });
  }
  return out.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

/** Current stock per branch: { branchId: { "productId|variantKey": { qty, level } } }. */
export async function stockByBranch(branchIds: string[] | null) {
  const rows = await db.branchStock.findMany({ where: branchIds ? { branchId: { in: branchIds } } : {} });
  const out: Record<string, Record<string, { qty: string; level: string | null }>> = {};
  for (const r of rows) (out[r.branchId] ??= {})[`${r.productId}|${r.variantKey}`] = { qty: r.quantity.toString(), level: r.reorderLevel?.toString() ?? null };
  return out;
}

export const MOVEMENT_LABEL: Record<string, string> = {
  TRANSFER_IN: "Received from admin",
  SALE: "Sold",
  SALE_VOID: "Invoice cancelled",
  DELIVERY: "Delivery order",
  DELIVERY_CANCEL: "Delivery cancelled",
  RETURN: "Customer return",
  ADJUSTMENT: "Correction",
  SALE_EDIT: "Invoice edited",
  DELIVERY_EDIT: "Delivery order edited",
  ACCOUNT_ORDER: "Hotel / restaurant order",
  ACCOUNT_ORDER_CANCEL: "Account order cancelled",
  ACCOUNT_ORDER_EDIT: "Account order edited",
  RAW_ISSUE: "Made from bulk stock",
};
export const MOVEMENT_TONE: Record<string, "green" | "gray" | "amber" | "red" | "blue"> = {
  TRANSFER_IN: "green",
  SALE: "blue",
  SALE_VOID: "amber",
  DELIVERY: "blue",
  DELIVERY_CANCEL: "amber",
  RETURN: "amber",
  ADJUSTMENT: "gray",
  SALE_EDIT: "gray",
  DELIVERY_EDIT: "gray",
  ACCOUNT_ORDER: "blue",
  ACCOUNT_ORDER_CANCEL: "amber",
  ACCOUNT_ORDER_EDIT: "gray",
  RAW_ISSUE: "green",
};

export type MovementFilter = { branchIds: string[] | null; branchId?: string; type?: string; q?: string; categoryId?: string; from?: Date; to?: Date; page: number };

export async function listMovements(f: MovementFilter, pageSize = 50) {
  const where: Prisma.StockMovementWhereInput = {
    ...(f.branchIds && { branchId: { in: f.branchIds } }),
    ...(f.branchId && { branchId: f.branchId }),
    ...(f.type && f.type in MOVEMENT_LABEL && { type: f.type as "SALE" }),
    ...((f.from || f.to) && { createdAt: { ...(f.from && { gte: f.from }), ...(f.to && { lt: f.to }) } }),
    ...((f.q || f.categoryId) && {
      product: {
        ...(f.categoryId && { categoryId: f.categoryId === "none" ? null : f.categoryId }),
        ...(f.q && { OR: [{ name: { contains: f.q, mode: "insensitive" } }, { code: { contains: f.q, mode: "insensitive" } }] }),
      },
    }),
  };
  const [rows, total] = await Promise.all([
    db.stockMovement.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (f.page - 1) * pageSize,
      take: pageSize,
      include: {
        branch: { select: { code: true, name: true } },
        createdBy: { select: { name: true } },
        sale: { select: { id: true, receiptNo: true } },
        returnOf: { select: { id: true, receiptNo: true } },
        deliveryOrder: { select: { id: true, orderNo: true } },
        transfer: { select: { id: true, transferNo: true } },
        edit: { select: { editNo: true, sale: { select: { id: true, receiptNo: true } }, deliveryOrder: { select: { id: true, orderNo: true } } } },
      },
    }),
    db.stockMovement.count({ where }),
  ]);
  return { rows, total, pageSize };
}
