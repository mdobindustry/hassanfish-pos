import "server-only";
import { db } from "@/lib/db/client";
import { can, type Actor } from "@/lib/permissions";
import { getTillCatalog } from "@/features/billing/catalog";
import type { OrderItemOption } from "./components/order-form";

/**
 * Branches the user may record account orders for, with each branch's products and prices.
 * With `onlyBranchId` (correcting an order) the caller has already checked access to that branch.
 */
export async function orderFormData(actor: Actor, onlyBranchId?: string) {
  const all = await db.branch.findMany({ where: { isActive: true, ...(onlyBranchId && { id: onlyBranchId }) }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const branches = onlyBranchId ? all : all.filter((b) => can(actor, "accounts.order", { branchId: b.id }));
  const catalogs: Record<string, OrderItemOption[]> = {};
  let categories: { id: string; name: string }[] = [];
  for (const b of branches) {
    const c = await getTillCatalog(b.id);
    categories = c.categories;
    catalogs[b.id] = c.items.map((i) => ({ key: i.key, productId: i.productId, variantId: i.variantId, name: i.name, categoryId: i.categoryId, unit: i.unit, unitLabel: i.unitLabel, price: i.price, allowDecimal: i.allowDecimal }));
  }
  return { branches, catalogs, categories };
}
