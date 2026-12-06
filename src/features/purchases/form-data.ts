import "server-only";
import { db } from "@/lib/db/client";

/** Items (with stock) and recent suppliers for the purchase / issue forms. */
export async function formLists() {
  const [items, suppliers] = await Promise.all([
    db.rawItem.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, unit: true, quantity: true } }),
    db.bulkPurchase.findMany({ where: { supplier: { not: null } }, distinct: ["supplier"], orderBy: { purchasedAt: "desc" }, take: 50, select: { supplier: true } }),
  ]);
  return {
    items: items.map((i) => ({ id: i.id, name: i.name, unit: i.unit, available: i.quantity.toString() })),
    suppliers: suppliers.map((s) => s.supplier!).filter(Boolean),
  };
}
