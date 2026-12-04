import "server-only";
import { db } from "@/lib/db/client";
import { UNIT_LABEL, type UnitKey } from "@/features/catalog/schema";

/** One sellable thing at the till: a product, or one variant of it. */
export type TillItem = {
  key: string; // productId or productId:variantId
  productId: string;
  variantId: string | null;
  name: string;
  nameUr: string | null;
  code: string;
  categoryId: string | null;
  unit: UnitKey;
  unitLabel: string;
  /** Effective price for this branch; null = entered at the till. */
  price: string | null;
  allowDecimal: boolean;
  favorite: boolean;
  barcodes: string[];
  /** Stock left at this branch (product's unit); null = never stocked here. */
  stock?: string | null;
};

export type TillCategory = { id: string; name: string };

type PriceSource = { price: unknown } | null | undefined;
const str = (v: PriceSource) => (v && v.price != null ? String(v.price) : null);

/**
 * Effective price: branch override → variant price → product price → null (open price).
 * Exported for the checkout, which recomputes prices on the server.
 */
export function effectivePrice(opts: { branch?: PriceSource; variant?: PriceSource; product: PriceSource }): string | null {
  return str(opts.branch) ?? str(opts.variant) ?? str(opts.product);
}

export async function getTillCatalog(branchId: string): Promise<{ items: TillItem[]; categories: TillCategory[] }> {
  const [products, overrides, categories, stockRows] = await Promise.all([
    db.product.findMany({
      where: { isActive: true, archivedAt: null, OR: [{ categoryId: null }, { category: { isActive: true } }] },
      include: { variants: { where: { isActive: true }, orderBy: { sortOrder: "asc" } }, barcodes: true },
      orderBy: [{ isFavorite: "desc" }, { name: "asc" }],
    }),
    db.branchPrice.findMany({ where: { branchId } }),
    db.category.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.branchStock.findMany({ where: { branchId }, select: { productId: true, variantKey: true, quantity: true } }),
  ]);
  const stock = new Map(stockRows.map((r) => [`${r.productId}|${r.variantKey}`, r.quantity.toString()]));
  const ov = new Map(overrides.map((o) => [`${o.productId}|${o.variantKey}`, o]));
  const items: TillItem[] = [];
  for (const p of products) {
    const unitLabel = p.unit === "CUSTOM" ? (p.unitLabel ?? "") : UNIT_LABEL[p.unit];
    const base = { productId: p.id, code: p.code, categoryId: p.categoryId, unit: p.unit, unitLabel, allowDecimal: p.allowDecimal, favorite: p.isFavorite };
    if (p.variants.length === 0) {
      const o = ov.get(`${p.id}|`);
      if (o && !o.isAvailable) continue;
      items.push({ ...base, key: p.id, variantId: null, name: p.name, nameUr: p.nameUr, price: effectivePrice({ branch: o, product: p }), stock: stock.get(`${p.id}|`) ?? null, barcodes: p.barcodes.filter((b) => !b.variantId).map((b) => b.code) });
    } else {
      for (const v of p.variants) {
        const o = ov.get(`${p.id}|${v.id}`);
        if (o && !o.isAvailable) continue;
        items.push({
          ...base,
          key: `${p.id}:${v.id}`,
          variantId: v.id,
          name: `${p.name} — ${v.name}`,
          nameUr: p.nameUr && v.nameUr ? `${p.nameUr} — ${v.nameUr}` : p.nameUr,
          price: effectivePrice({ branch: o, variant: v, product: p }),
          stock: stock.get(`${p.id}|${v.id}`) ?? null,
          // A product-level barcode on a product with variants would be ambiguous, so only variant barcodes apply.
          barcodes: [...p.barcodes.filter((b) => b.variantId === v.id).map((b) => b.code)],
        });
      }
    }
  }
  return { items, categories };
}
