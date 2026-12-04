import "server-only";
import { db } from "@/lib/db/client";
import { getTillCatalog } from "@/features/billing/catalog";
import { formatQty } from "@/lib/calculations/money";
import { unitText } from "@/features/inventory/units";
import type { CatalogItem, EditLine } from "./components/invoice-editor";

type Item = { id: string; productId: string | null; variantId: string | null; name: string; unit: Parameters<typeof unitText>[0]; unitLabel: string | null; quantity: { toString(): string; isInteger(): boolean }; unitPrice: { toFixed(n: number): string } };

/** Lines and the branch catalogue for the invoice editor. */
export async function editorData(branchId: string, items: Item[]) {
  const [{ items: catalog }, products] = await Promise.all([
    getTillCatalog(branchId),
    db.product.findMany({ where: { id: { in: items.flatMap((i) => (i.productId ? [i.productId] : [])) } }, select: { id: true, allowDecimal: true } }),
  ]);
  const stockOf = new Map(catalog.map((c) => [`${c.productId}|${c.variantId ?? ""}`, c.stock ?? null]));
  const lines: EditLine[] = items.map((i) => ({
    key: i.id,
    itemId: i.id,
    productId: i.productId,
    variantId: i.variantId,
    name: i.name,
    unit: unitText(i.unit, i.unitLabel),
    quantity: formatQty(i.quantity.toString()).replace(/,/g, ""),
    unitPrice: i.unitPrice.toFixed(2),
    openPrice: false,
    allowDecimal: products.find((p) => p.id === i.productId)?.allowDecimal ?? (i.unit === "KG" || i.unit === "GRAM" || !i.quantity.isInteger()),
    stock: i.productId ? (stockOf.get(`${i.productId}|${i.variantId ?? ""}`) ?? null) : null,
  }));
  const cat: CatalogItem[] = catalog.map((c) => ({ key: c.key, productId: c.productId, variantId: c.variantId, name: c.name, code: c.code, unit: c.unitLabel, price: c.price, allowDecimal: c.allowDecimal, stock: c.stock ?? null }));
  return { lines, catalog: cat };
}
